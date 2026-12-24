import { CONTENT_ID_PATTERN, CURRICULUM_FILE } from "@learn-rig/contract";
import { type Document, isPair, isScalar, isSeq, parseDocument, visit } from "yaml";
import type { TaskOutput } from "../ops/types.js";
import type { IdAssignment, IdNamespace, IdReservations } from "./reserve.js";
import { toContentId } from "./slug.js";
import { applyEdits, renameEdits, replaceScalar, type TextEdit } from "./yaml-text.js";

/**
 * Runner-assigned ids (plan §7 "Stable content identity"): agents suggest ids, the runner
 * assigns them. New tracks, nodes and practice items get a claimed id (made unique job-wide and
 * never reused), and every reference inside the task's output follows the rename. Ids already
 * in the rig at HEAD are never changed here: the id-stability gate judges them. Pure.
 */

export interface AssignResult {
  readonly output: TaskOutput;
  readonly assignments: readonly IdAssignment[];
}

const PRACTICE_FILE = /^nodes\/([^/]+)\/practice\.yaml$/;
const LAYER_FILE = /^nodes\/([^/]+)\/(L\d)\.md$/;

function parse(text: string): Document | undefined {
  const doc = parseDocument(text, { uniqueKeys: false });
  return doc.errors.length > 0 ? undefined : doc;
}

function stringAt(doc: Document, path: readonly (string | number)[]): string | undefined {
  const value = doc.getIn(path);
  return typeof value === "string" ? value : undefined;
}

function seqLength(doc: Document, path: readonly (string | number)[]): number {
  const node = doc.getIn(path, true);
  return isSeq(node) ? node.items.length : 0;
}

/**
 * Keys whose scalar (or list of scalars) values refer to node or track ids. `formerly` and
 * `newId` are left out: `formerly` lists ids at HEAD, which are never renamed, and `newId`
 * defines an id.
 */
const NODE_REF_KEYS = new Set(["requires", "after", "order"]);
const TRACK_REF_KEYS = new Set(["track", "toTrack", "afterTrack"]);

/** Places in a pending change set where a common key refers to an id (Rig Contract 1.4). */
const NEW_PART_ARGS = "pendingChangeSet.changes.phase.args";
const UPDATE_SOURCES = "pendingChangeSet.sources";

/** The string value of a scalar node, if it is one. */
function scalarString(node: unknown): string | undefined {
  return isScalar(node) && typeof node.value === "string" ? node.value : undefined;
}

/** The keys of the pairs on the way to a node, outermost first. */
function keyChain(path: readonly unknown[]): unknown[] {
  return path.filter(isPair).map((step) => (isScalar(step.key) ? step.key.value : undefined));
}

/**
 * Tracks which ids one output defines. An id at HEAD keeps its id at its first definition in
 * its own place (`home`); every other definition is new and is claimed, so a duplicate, a
 * retired id or a `formerly` alias gets `-2`. `used` makes repeats in one output differ.
 */
class Definitions {
  readonly #used = new Set<string>();
  readonly #seen = new Set<string>();
  readonly reservations: IdReservations;
  readonly namespace: IdNamespace;
  readonly taskId: string;
  readonly home: string;
  readonly assignments: IdAssignment[];

  constructor(
    reservations: IdReservations,
    namespace: IdNamespace,
    taskId: string,
    home: string,
    assignments: IdAssignment[],
  ) {
    this.reservations = reservations;
    this.namespace = namespace;
    this.taskId = taskId;
    this.home = home;
    this.assignments = assignments;
  }

  /** True when this output already defined `id` (a later definition is a duplicate). */
  definedBefore(id: string): boolean {
    return this.#used.has(id);
  }

  /** The id to use for a definition of `id`. */
  define(id: string): string {
    if (this.reservations.isLive(this.namespace, id, this.home) && !this.#seen.has(id)) {
      this.#seen.add(id);
      this.#used.add(id);
      return id;
    }
    const assigned = this.reservations.claim(
      this.namespace,
      id,
      this.taskId,
      this.namespace,
      this.#used,
    );
    this.#used.add(assigned);
    this.assignments.push({ namespace: this.namespace, suggested: id, assigned });
    return assigned;
  }
}

/**
 * Claims ids for new tracks and nodes in `curriculum.yaml`. A renamed definition is edited in
 * place; references follow it only when the HEAD id it collided with is not an active entry
 * (a retired node or a `formerly` alias), since a reference to an active id means that entry.
 * A second definition of an id that is new in this output never moves references: they mean
 * the first definition.
 */
function assignCurriculum(
  text: string,
  reservations: IdReservations,
  taskId: string,
  assignments: IdAssignment[],
): { text: string; nodeRenames: Map<string, string> } {
  const nodeRenames = new Map<string, string>();
  const doc = parse(text);
  if (doc === undefined) {
    return { text, nodeRenames };
  }
  const trackRenames = new Map<string, string>();
  const tracks = new Definitions(reservations, "track", taskId, "", assignments);
  const nodes = new Definitions(reservations, "node", taskId, "", assignments);
  const edits: TextEdit[] = [];
  const define = (
    defs: Definitions,
    path: readonly (string | number)[],
    renames: Map<string, string>,
  ) => {
    const scalar = doc.getIn(path, true);
    const id = scalarString(scalar);
    if (id === undefined) {
      return;
    }
    // An id new in this output and defined twice: references mean the first definition.
    const duplicate = defs.definedBefore(id) && !reservations.existed(defs.namespace, id);
    const assigned = defs.define(id);
    if (assigned === id) {
      return;
    }
    const edit = replaceScalar(scalar, assigned);
    if (edit !== undefined) {
      edits.push(edit);
    }
    if (!duplicate && !reservations.isActive(defs.namespace, id)) {
      renames.set(id, assigned);
    }
  };
  for (let t = 0; t < seqLength(doc, ["tracks"]); t += 1) {
    define(tracks, ["tracks", t, "id"], trackRenames);
    for (let n = 0; n < seqLength(doc, ["tracks", t, "nodes"]); n += 1) {
      define(nodes, ["tracks", t, "nodes", n, "id"], nodeRenames);
    }
  }
  for (let c = 0; c < seqLength(doc, ["pendingChangeSet", "changes"]); c += 1) {
    const type = stringAt(doc, ["pendingChangeSet", "changes", c, "type"]);
    if (type === "add") {
      define(nodes, ["pendingChangeSet", "changes", c, "node", "id"], nodeRenames);
    } else if (type === "rename") {
      define(nodes, ["pendingChangeSet", "changes", c, "newId"], nodeRenames);
    } else if (type === "add-track") {
      const track = ["pendingChangeSet", "changes", c, "track"];
      define(tracks, [...track, "id"], trackRenames);
      for (let n = 0; n < seqLength(doc, [...track, "nodes"]); n += 1) {
        define(nodes, [...track, "nodes", n, "id"], nodeRenames);
      }
    }
  }
  if (nodeRenames.size > 0 || trackRenames.size > 0) {
    visit(doc, {
      Pair(_key, pair, path) {
        const key = scalarString(pair.key);
        if (key === undefined) {
          return;
        }
        if (TRACK_REF_KEYS.has(key)) {
          edits.push(...renameEdits(pair.value, trackRenames));
        } else if (NODE_REF_KEYS.has(key)) {
          edits.push(...renameEdits(pair.value, nodeRenames));
        } else if (key === "tracks" && keyChain(path).join(".") === NEW_PART_ARGS) {
          edits.push(...renameEdits(pair.value, trackRenames));
        } else if (key === "node" && keyChain(path).join(".") === UPDATE_SOURCES) {
          edits.push(...renameEdits(pair.value, nodeRenames));
        } else if (key === "id") {
          // Only a change's `id` refers to a node; every other `id` is a definition.
          const keys = keyChain(path);
          if (keys.length === 2 && keys[0] === "pendingChangeSet" && keys[1] === "changes") {
            edits.push(...renameEdits(pair.value, nodeRenames));
          }
        }
      },
    });
  }
  return { text: edits.length === 0 ? text : applyEdits(text, edits), nodeRenames };
}

/** Rewrites invalid beat ids in a layer's directives; returns the beat renames. */
function normalizeBeatIds(
  text: string,
  assignments: IdAssignment[],
): { text: string; renames: Map<string, string> } {
  const renames = new Map<string, string>();
  const out = text.replace(
    /^(\s*:{3,}beat\{)([^}\n]*)\}/gm,
    (whole, open: string, attrs: string) => {
      const next = attrs.replace(/#([^\s}]+)/, (token, id: string) => {
        if (CONTENT_ID_PATTERN.test(id)) {
          return token;
        }
        const fixed = toContentId(id, "b");
        renames.set(id, fixed);
        assignments.push({ namespace: "beat", suggested: id, assigned: fixed });
        return `#${fixed}`;
      });
      return next === attrs ? whole : `${open}${next}}`;
    },
  );
  return { text: out, renames };
}

/** Claims ids for new practice items and follows beat renames in `tests`. */
function assignPractice(
  text: string,
  folder: string,
  reservations: IdReservations,
  taskId: string,
  beatRenames: ReadonlyMap<string, ReadonlyMap<string, string>> | undefined,
  assignments: IdAssignment[],
): string {
  const doc = parse(text);
  if (doc === undefined) {
    return text;
  }
  const items = new Definitions(reservations, "item", taskId, folder, assignments);
  const edits: TextEdit[] = [];
  const count = seqLength(doc, ["items"]);
  for (let i = 0; i < count; i += 1) {
    const scalar = doc.getIn(["items", i, "id"], true);
    const id = scalarString(scalar);
    if (id !== undefined) {
      const assigned = items.define(id);
      const edit = assigned === id ? undefined : replaceScalar(scalar, assigned);
      if (edit !== undefined) {
        edits.push(edit);
      }
    }
    const level = stringAt(doc, ["items", i, "level"]);
    const renames = level === undefined ? undefined : beatRenames?.get(level);
    if (
      renames !== undefined &&
      doc.getIn(["items", i, "bridge"]) === undefined &&
      doc.getIn(["items", i, "retired"]) !== true
    ) {
      edits.push(...renameEdits(doc.getIn(["items", i, "tests"], true), renames));
    }
  }
  return edits.length === 0 ? text : applyEdits(text, edits);
}

/**
 * Assigns ids in a task's output. `taskId` owns the claims, so a retry of the same task gets
 * the same ids, while another task suggesting the same id gets `-2`.
 */
export function assignIds(
  output: TaskOutput,
  reservations: IdReservations,
  taskId: string,
): AssignResult {
  const assignments: IdAssignment[] = [];
  const writes = new Map(Object.entries(output.writes));

  let nodeRenames = new Map<string, string>();
  const curriculum = writes.get(CURRICULUM_FILE);
  if (typeof curriculum === "string") {
    const result = assignCurriculum(curriculum, reservations, taskId, assignments);
    writes.set(CURRICULUM_FILE, result.text);
    nodeRenames = result.nodeRenames;
  }

  // Follow node renames in paths: nodes/<old>/… → nodes/<new>/….
  const renamed = new Map<string, string | null>();
  for (const [path, content] of writes) {
    const parts = path.split("/");
    const next =
      parts[0] === "nodes" && parts[1] !== undefined ? nodeRenames.get(parts[1]) : undefined;
    renamed.set(next === undefined ? path : ["nodes", next, ...parts.slice(2)].join("/"), content);
  }

  const beatRenames = new Map<string, Map<string, ReadonlyMap<string, string>>>();
  for (const [path, content] of renamed) {
    const layer = LAYER_FILE.exec(path);
    if (layer?.[1] !== undefined && layer[2] !== undefined && typeof content === "string") {
      const result = normalizeBeatIds(content, assignments);
      renamed.set(path, result.text);
      const forNode = beatRenames.get(layer[1]) ?? new Map<string, ReadonlyMap<string, string>>();
      forNode.set(layer[2], result.renames);
      beatRenames.set(layer[1], forNode);
    }
  }
  for (const [path, content] of renamed) {
    const practice = PRACTICE_FILE.exec(path);
    if (practice?.[1] !== undefined && typeof content === "string") {
      renamed.set(
        path,
        assignPractice(
          content,
          practice[1],
          reservations,
          taskId,
          beatRenames.get(practice[1]),
          assignments,
        ),
      );
    }
  }

  const proposedSources =
    output.proposedSources === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(output.proposedSources).map(([node, records]) => [
            nodeRenames.get(node) ?? node,
            records,
          ]),
        );
  return {
    output: {
      ...output,
      writes: Object.fromEntries(renamed),
      ...(proposedSources === undefined ? {} : { proposedSources }),
    },
    assignments,
  };
}
