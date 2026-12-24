import {
  type Document,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  Pair,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";
import { type Diagnostic, error } from "../diagnostics.js";
import type { Change, ChangeSetNode } from "../schemas/change-set.js";
import type { Curriculum } from "../schemas/curriculum.js";
import { CURRICULUM_FILE } from "../version.js";

/** A node id a change set renamed: `nodes/<from>/` moves to `nodes/<to>/` on approval. */
export interface ChangeSetRename {
  readonly from: string;
  readonly to: string;
}

export interface ApplyChangeSetResult {
  /**
   * `curriculum.yaml` with the changes applied and `pendingChangeSet` removed. When any
   * diagnostic is reported, this is the input text unchanged.
   */
  readonly text: string;
  /** HEAD id → final id, one entry per renamed node (chains are collapsed). */
  readonly renames: readonly ChangeSetRename[];
  readonly diagnostics: readonly Diagnostic[];
}

interface TrackState {
  readonly map: YAMLMap;
  readonly seq: YAMLSeq;
}

/** Keys a new `retired` / `formerly` entry is placed after, so files read naturally. */
const NODE_HEAD_KEYS = ["id", "title", "role", "summary"];
const NODE_FORMERLY_AFTER = [...NODE_HEAD_KEYS, "tags", "aliases"];
const TRACK_HEAD_KEYS = ["id", "title", "summary"];

function stringOf(map: YAMLMap, key: string): string | undefined {
  const value = map.get(key);
  return typeof value === "string" ? value : undefined;
}

function idOf(map: YAMLMap): string {
  return stringOf(map, "id") ?? "";
}

function isRetired(map: YAMLMap): boolean {
  return map.get("retired") === true;
}

function roleOf(map: YAMLMap): string {
  return stringOf(map, "role") ?? "concept";
}

/** Sets `key`, inserting a new pair after the last of `afterKeys` present (else at the end). */
function setAfter(map: YAMLMap, key: string, value: unknown, afterKeys: readonly string[]): void {
  if (map.has(key)) {
    map.set(key, value);
    return;
  }
  let at = -1;
  for (const [index, pair] of map.items.entries()) {
    const name = isScalar(pair.key) ? pair.key.value : pair.key;
    if (typeof name === "string" && afterKeys.includes(name)) {
      at = index;
    }
  }
  map.items.splice(at + 1, 0, new Pair(key, value));
}

/** A flow sequence of ids, the style the paper rigs use (`requires: [a, b]`). */
function flowSeq(doc: Document, ids: readonly string[]): YAMLSeq {
  const seq = doc.createNode([...ids]) as YAMLSeq;
  seq.flow = true;
  return seq;
}

/** The ids a sequence lists. */
function seqIds(node: unknown): string[] {
  if (!isSeq(node)) {
    return [];
  }
  return node.items.flatMap((item) =>
    isScalar(item) && typeof item.value === "string" ? [item.value] : [],
  );
}

/**
 * Applies a curriculum's pending change set (FEAT-005 D5). Pure: no I/O. Changes apply in
 * order, and each one sees the result of the ones before it. The YAML Document API keeps
 * comments and key order. Problems are diagnostics on `curriculum.yaml` at
 * `pendingChangeSet.changes[i]`, never exceptions. Without a pending set, the text comes back
 * unchanged.
 */
export function applyChangeSet(text: string, curriculum: Curriculum): ApplyChangeSetResult {
  const changeSet = curriculum.pendingChangeSet;
  if (changeSet === undefined) {
    return { text, renames: [], diagnostics: [] };
  }
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, uniqueKeys: true, schema: "core" });
  const tracksNode = doc.getIn(["tracks"], true);
  if (doc.errors.length > 0 || !isSeq(tracksNode)) {
    return {
      text,
      renames: [],
      diagnostics: [
        error(
          "changeSet.apply.unknown",
          CURRICULUM_FILE,
          "tracks",
          "curriculum.yaml could not be read as a list of tracks",
        ),
      ],
    };
  }

  const tracks: TrackState[] = [];
  const register = (item: unknown) => {
    const nodes = isMap(item) ? item.get("nodes", true) : undefined;
    if (isMap(item) && isSeq(nodes)) {
      tracks.push({ map: item, seq: nodes });
    }
  };
  for (const item of tracksNode.items) {
    register(item);
  }

  const diagnostics: Diagnostic[] = [];
  const renames: { from: string; to: string }[] = [];

  const lineOf = (index: number): number | undefined => {
    const node = doc.getIn(["pendingChangeSet", "changes", index], true) as Node | undefined;
    return node?.range ? lineCounter.linePos(node.range[0]).line : undefined;
  };

  const findTrack = (id: string) => tracks.find((track) => idOf(track.map) === id);
  const findNode = (id: string) => {
    for (const track of tracks) {
      const index = track.seq.items.findIndex((item) => isMap(item) && idOf(item) === id);
      if (index !== -1) {
        return { track, index, map: track.seq.items[index] as YAMLMap };
      }
    }
    return undefined;
  };
  const allNodes = () =>
    tracks.flatMap((track) => track.seq.items.filter((item): item is YAMLMap => isMap(item)));
  /** Ids that can never be given to another node: live or retired ids and every alias. */
  const takenIds = () => {
    const out = new Set<string>(tracks.map((track) => idOf(track.map)));
    for (const node of allNodes()) {
      out.add(idOf(node));
      for (const old of seqIds(node.get("formerly", true))) {
        out.add(old);
      }
    }
    return out;
  };

  /** Where a node goes in `track`: after `after`, else before the active boss, else at the end. */
  const placement = (track: TrackState, after: string | undefined): number => {
    const items = track.seq.items;
    if (after !== undefined) {
      return items.findIndex((item) => isMap(item) && idOf(item) === after) + 1;
    }
    const boss = items.findIndex(
      (item) => isMap(item) && roleOf(item) === "boss" && !isRetired(item),
    );
    return boss === -1 ? items.length : boss;
  };

  for (const [c, change] of changeSet.changes.entries()) {
    const field = `pendingChangeSet.changes[${c}]`;
    const problems: Diagnostic[] = [];
    const fail = (code: string, message: string) =>
      problems.push(error(code, CURRICULUM_FILE, field, message, lineOf(c)));
    const unknown = (id: string, what: string) =>
      fail(
        "changeSet.apply.unknown",
        `${what} \`${id}\` does not exist at this point in the change set`,
      );
    const retired = (id: string, what: string) =>
      fail("changeSet.apply.retired", `${what} \`${id}\` is retired and cannot be changed`);

    /** Checks `after` names an active node of `track`. */
    const checkAfter = (track: TrackState, after: string | undefined) => {
      if (after === undefined) {
        return;
      }
      const target = findNode(after);
      if (target === undefined || target.track !== track) {
        fail(
          "changeSet.apply.unknown",
          `\`after\` names \`${after}\`, which is not a node of track \`${idOf(track.map)}\``,
        );
      } else if (isRetired(target.map)) {
        retired(after, "node");
      }
    };

    const applyOne = (change: Change): void => {
      switch (change.type) {
        case "add": {
          const track = findTrack(change.track);
          if (track === undefined) {
            unknown(change.track, "track");
            return;
          }
          if (isRetired(track.map)) {
            retired(change.track, "track");
            return;
          }
          checkAfter(track, change.after);
          if (takenIds().has(change.node.id)) {
            fail("changeSet.add.taken", `node id \`${change.node.id}\` is already used`);
          }
          for (const required of change.node.requires) {
            if (findNode(required) === undefined) {
              unknown(required, "prerequisite");
            }
          }
          if (problems.length > 0) {
            return;
          }
          track.seq.items.splice(placement(track, change.after), 0, newNode(doc, change.node));
          return;
        }
        case "retire": {
          const node = findNode(change.id);
          const track = findTrack(change.id);
          if (node !== undefined) {
            setAfter(node.map, "retired", true, NODE_HEAD_KEYS);
          } else if (track !== undefined) {
            setAfter(track.map, "retired", true, TRACK_HEAD_KEYS);
          } else {
            unknown(change.id, "node or track");
          }
          return;
        }
        case "rename": {
          if (findTrack(change.id) !== undefined) {
            fail(
              "changeSet.rename.track",
              `\`${change.id}\` is a track; only nodes can be renamed (track ids have no \`formerly\`)`,
            );
            return;
          }
          const node = findNode(change.id);
          if (node === undefined) {
            unknown(change.id, "node");
            return;
          }
          if (isRetired(node.map)) {
            retired(change.id, "node");
            return;
          }
          if (takenIds().has(change.newId)) {
            fail(
              "changeSet.rename.taken",
              `\`${change.newId}\` is already a node or track id, a retired id or a former id; ids are never reused`,
            );
            return;
          }
          node.map.set("id", change.newId);
          if (change.title !== undefined) {
            node.map.set("title", change.title);
          }
          const formerly = node.map.get("formerly", true);
          if (isSeq(formerly)) {
            formerly.add(doc.createNode(change.id));
          } else {
            setAfter(node.map, "formerly", flowSeq(doc, [change.id]), NODE_FORMERLY_AFTER);
          }
          for (const other of allNodes()) {
            const requires = other.get("requires", true);
            if (isSeq(requires)) {
              for (const item of requires.items) {
                if (isScalar(item) && item.value === change.id) {
                  item.value = change.newId;
                }
              }
            }
          }
          const earlier = renames.find((rename) => rename.to === change.id);
          if (earlier === undefined) {
            renames.push({ from: change.id, to: change.newId });
          } else {
            earlier.to = change.newId;
          }
          return;
        }
        case "move": {
          const node = findNode(change.id);
          const track = findTrack(change.toTrack);
          if (node === undefined) {
            unknown(change.id, "node");
          }
          if (track === undefined) {
            unknown(change.toTrack, "track");
          }
          if (node === undefined || track === undefined) {
            return;
          }
          if (node.track === track) {
            fail(
              "changeSet.move.same-track",
              `\`${change.id}\` is already in track \`${change.toTrack}\`; use \`reorder\` to change its place`,
            );
            return;
          }
          if (isRetired(node.map)) {
            retired(change.id, "node");
          }
          if (isRetired(track.map)) {
            retired(change.toTrack, "track");
          }
          checkAfter(track, change.after);
          if (problems.length > 0) {
            return;
          }
          node.track.seq.items.splice(node.index, 1);
          track.seq.items.splice(placement(track, change.after), 0, node.map);
          return;
        }
        case "reorder": {
          const track = findTrack(change.track);
          if (track === undefined) {
            unknown(change.track, "track");
            return;
          }
          if (isRetired(track.map)) {
            retired(change.track, "track");
            return;
          }
          const items = track.seq.items.filter((item): item is YAMLMap => isMap(item));
          const active = items.filter((item) => !isRetired(item));
          const activeIds = new Set(active.map(idOf));
          for (const id of change.order) {
            if (findNode(id) === undefined) {
              unknown(id, "node");
            }
          }
          if (problems.length > 0) {
            return;
          }
          const listed = new Set(change.order);
          const missing = [...activeIds].filter((id) => !listed.has(id));
          const extra = change.order.filter((id) => !activeIds.has(id));
          if (missing.length > 0 || extra.length > 0 || listed.size !== change.order.length) {
            const parts = [
              missing.length > 0 ? `missing ${missing.join(", ")}` : "",
              extra.length > 0 ? `not active nodes of this track: ${extra.join(", ")}` : "",
              listed.size !== change.order.length ? "an id is listed twice" : "",
            ].filter((part) => part !== "");
            fail(
              "changeSet.reorder.incomplete",
              `\`order\` must list every active node of track \`${change.track}\` exactly once (${parts.join("; ")})`,
            );
            return;
          }
          const byId = new Map(active.map((item) => [idOf(item), item]));
          const ordered = change.order.map((id) => byId.get(id) as YAMLMap);
          track.seq.items = [...ordered, ...items.filter(isRetired)];
          return;
        }
        case "requires": {
          const node = findNode(change.id);
          if (node === undefined) {
            unknown(change.id, "node");
            return;
          }
          if (isRetired(node.map)) {
            retired(change.id, "node");
            return;
          }
          for (const required of change.requires) {
            if (findNode(required) === undefined) {
              unknown(required, "prerequisite");
            }
          }
          if (problems.length > 0) {
            return;
          }
          if (change.requires.length === 0) {
            node.map.delete("requires");
          } else {
            node.map.set("requires", flowSeq(doc, change.requires));
          }
          return;
        }
        case "add-track": {
          const { track, afterTrack } = change;
          const after = afterTrack === undefined ? undefined : findTrack(afterTrack);
          if (afterTrack !== undefined && after === undefined) {
            unknown(afterTrack, "track");
          } else if (after !== undefined && isRetired(after.map)) {
            retired(afterTrack ?? "", "track");
          }
          const taken = takenIds();
          if (taken.has(track.id)) {
            fail("changeSet.add.taken", `track id \`${track.id}\` is already used`);
          }
          taken.add(track.id);
          for (const node of track.nodes) {
            if (taken.has(node.id)) {
              fail("changeSet.add.taken", `node id \`${node.id}\` is already used`);
            }
            taken.add(node.id);
          }
          const own = new Set(track.nodes.map(({ id }) => id));
          for (const required of new Set(track.nodes.flatMap(({ requires }) => requires))) {
            if (!own.has(required) && findNode(required) === undefined) {
              unknown(required, "prerequisite");
            }
          }
          if (problems.length > 0) {
            return;
          }
          const map = newTrack(doc, track);
          const at = after === undefined ? -1 : tracksNode.items.indexOf(after.map);
          tracksNode.items.splice(at === -1 ? tracksNode.items.length : at + 1, 0, map);
          register(map);
          return;
        }
        case "add-phase":
          // Parts are in rig.yaml; `applyUpdate` adds them.
          return;
      }
    };
    applyOne(change);
    diagnostics.push(...problems);
  }

  if (diagnostics.length > 0) {
    return { text, renames: [], diagnostics };
  }
  doc.delete("pendingChangeSet");
  return {
    text: doc.toString({ lineWidth: 0, flowCollectionPadding: false }),
    renames,
    diagnostics: [],
  };
}

/** A new track as YAML, with its nodes. */
function newTrack(doc: Document, track: Extract<Change, { type: "add-track" }>["track"]): YAMLMap {
  const map = doc.createNode({
    id: track.id,
    title: track.title,
    ...(track.summary === undefined ? {} : { summary: track.summary }),
  }) as YAMLMap;
  const nodes = doc.createNode([]) as YAMLSeq;
  nodes.items = track.nodes.map((node) => newNode(doc, node));
  map.set("nodes", nodes);
  return map;
}

/** A new node as YAML, with empty lists and the default role left out. */
function newNode(doc: Document, node: ChangeSetNode): YAMLMap {
  const plain: Record<string, unknown> = { id: node.id, title: node.title };
  if (node.role !== "concept") {
    plain.role = node.role;
  }
  if (node.summary !== undefined) {
    plain.summary = node.summary;
  }
  const map = doc.createNode(plain) as YAMLMap;
  for (const key of ["tags", "aliases", "requires"] as const) {
    if (node[key].length > 0) {
      map.set(key, flowSeq(doc, node[key]));
    }
  }
  return map;
}
