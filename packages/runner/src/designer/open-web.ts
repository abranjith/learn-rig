import {
  type Change,
  type ChangeSet,
  type ChapterDepth,
  changeSchema,
  checkNames,
  type Diagnostic,
  error,
  freeId,
  hasPrivateSources,
  levelId,
  type NamesAgreement,
  type OpenWebScope,
  openWebNames,
  partCovers,
  type Rig,
  sharedNames,
  type Track,
  updateDepths,
} from "@learn-rig/contract";
import { stringify } from "yaml";
import { toContentId } from "../ids/slug.js";
import type { OpProblem } from "../ops/types.js";

/**
 * What an open-web run learns about a course that exists (FEAT-030). This module is the only way
 * course text gets into such a run: it picks each field from a list and never copies a course
 * file. Everything has a handle (`c1`, `t1`), so the run sees no id, and in a course with sources
 * of the learner's own it holds no text that could have come from them, only the names the
 * learner agreed to share.
 */

export const OUTLINE_FILE = "outline.yaml";
export const CHANGE_SET_FILE = "change-set.yaml";
/** Stands for a name the learner keeps private. */
export const KEPT_PRIVATE = "(kept private)";

type HandleKind = "chapter" | "topic" | "comparison";
const LETTER: Readonly<Record<HandleKind, string>> = { chapter: "c", topic: "t", comparison: "b" };
const HANDLE = /^[ctb]\d+$/;

/** Handles in both directions. A waiting one names something only the pending change set has. */
export class HandleTable {
  readonly #ids = new Map<string, { kind: HandleKind; id: string; waiting: boolean }>();
  readonly #handles = new Map<string, string>();
  readonly #counts: Record<HandleKind, number> = { chapter: 0, topic: 0, comparison: 0 };

  add(kind: HandleKind, id: string, waiting = false): string {
    const known = this.handleOf(kind, id);
    if (known !== undefined) return known;
    this.#counts[kind] += 1;
    const handle = `${LETTER[kind]}${this.#counts[kind]}`;
    this.#ids.set(handle, { kind, id, waiting });
    this.#handles.set(`${kind} ${id}`, handle);
    return handle;
  }

  handleOf(kind: HandleKind, id: string): string | undefined {
    return this.#handles.get(`${kind} ${id}`);
  }

  /** The course's id for a handle of this kind. */
  idOf(kind: HandleKind, handle: string): string | undefined {
    const entry = this.#ids.get(handle);
    return entry?.kind === kind ? entry.id : undefined;
  }

  isWaiting(handle: string): boolean {
    return this.#ids.get(handle)?.waiting === true;
  }
}

interface OutlineTopic {
  readonly id: string;
  readonly title: string;
  readonly role?: "overview" | "boss";
  readonly summary?: string;
  /** Topics that come first. */
  readonly requires?: readonly string[];
}
interface OutlineChapter {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  /** Depths whose lessons are planned or written. */
  readonly depths?: readonly string[];
  readonly topics: readonly OutlineTopic[];
}
interface OutlinePage {
  readonly url: string;
  readonly title: string;
  readonly topic: string;
}

export interface OpenWebOutline {
  readonly title: string;
  readonly goal?: string;
  readonly prior?: string;
  readonly time?: string;
  readonly persona?: string;
  readonly comparisons: readonly { readonly id: string; readonly familiar: string }[];
  readonly depths: readonly {
    readonly id: string;
    readonly label: string;
    readonly guidance?: string;
  }[];
  readonly chapters: readonly OutlineChapter[];
  readonly waiting?: {
    readonly changes: readonly unknown[];
    readonly depths: readonly { readonly chapter: string; readonly depth: string }[];
    readonly pages: readonly OutlinePage[];
    readonly leftOut?: ChangeSet["leftOut"];
  };
  readonly pages: readonly OutlinePage[];
  readonly startingPages: readonly string[];
  readonly allowedSites: readonly string[];
  readonly avoidedSites: readonly string[];
}

export interface OpenWebStaging {
  readonly outline: OpenWebOutline;
  readonly table: HandleTable;
  /** `outline.yaml`. */
  readonly text: string;
}

export interface OpenWebInput {
  /** The course; for a search for a waiting update's sources, the course after that update. */
  readonly rig: Rig;
  /** Ids the learner keeps private; only used in a course with private sources. */
  readonly keepPrivate?: readonly string[] | undefined;
  /** Only these chapters. */
  readonly chapters?: readonly string[] | undefined;
}

export function buildOpenWebOutline({
  rig,
  keepPrivate = [],
  chapters,
}: OpenWebInput): OpenWebStaging {
  const { manifest, curriculum } = rig;
  const { learner, levels, bridges, sourcePolicy, startPages = [], phases } = manifest;
  const isPrivate = hasPrivateSources(rig);
  const kept = new Set(isPrivate ? keepPrivate : []);
  const table = new HandleTable();
  const named = (id: string, name: string, chapter?: string) =>
    kept.has(id) || (chapter !== undefined && kept.has(chapter)) ? KEPT_PRIVATE : name;
  /** Text an agent wrote, perhaps from the learner's own notes. */
  const written = <K extends string>(key: K, value: string | undefined) =>
    (isPrivate || value === undefined ? {} : { [key]: value }) as { [key in K]?: string };

  const tracks = (curriculum?.tracks ?? []).filter(({ retired }) => !retired);
  const home = new Map<string, string>();
  for (const track of tracks) {
    table.add("chapter", track.id);
    for (const node of track.nodes) {
      if (node.retired) continue;
      table.add("topic", node.id);
      home.set(node.id, track.id);
    }
  }
  const set = curriculum?.pendingChangeSet;
  for (const change of set?.changes ?? []) {
    if (change.type === "add-track") {
      table.add("chapter", change.track.id, true);
      for (const { id } of change.track.nodes) {
        table.add("topic", id, true);
        home.set(id, change.track.id);
      }
    } else if (change.type === "add") {
      table.add("topic", change.node.id, true);
      home.set(change.node.id, change.track);
    } else if (change.type === "rename") {
      table.add("topic", change.newId, true);
      const track = home.get(change.id);
      if (track !== undefined) home.set(change.newId, track);
    }
  }
  const topicHandles = (ids: readonly string[]) =>
    ids.flatMap((id) => table.handleOf("topic", id) ?? []);

  type Node = Pick<Track["nodes"][number], "id" | "title" | "summary" | "role" | "requires">;
  const topicOf = (node: Node, chapter: string): OutlineTopic => {
    const requires = topicHandles(node.requires);
    return {
      id: table.add("topic", node.id),
      title: named(node.id, node.title, chapter),
      ...(node.role === "concept" ? {} : { role: node.role }),
      ...written("summary", node.summary),
      ...(isPrivate || requires.length === 0 ? {} : { requires }),
    };
  };
  const pagesOf = (
    topic: string,
    planned: readonly {
      readonly title: string;
      readonly via: { readonly type: string; readonly url?: string };
    }[],
  ): OutlinePage[] => {
    const chapter = home.get(topic);
    // An address says what its topic is about.
    if (named(topic, "", chapter) === KEPT_PRIVATE) return [];
    return planned.flatMap(({ via, title }) =>
      via.type === "web" && via.url !== undefined
        ? [{ url: via.url, title, topic: table.add("topic", topic) }]
        : [],
    );
  };
  const inScope = tracks.filter(({ id }) => chapters?.includes(id) !== false);

  const waiting = (): OpenWebOutline["waiting"] => {
    if (set === undefined || chapters !== undefined) return undefined;
    const { leftOut } = set;
    const topic = (id: string) => table.add("topic", id);
    const chapter = (id: string) => table.add("chapter", id);
    return {
      changes: set.changes.flatMap((change): unknown[] => {
        switch (change.type) {
          case "add":
            return [
              {
                type: change.type,
                track: chapter(change.track),
                ...(change.after === undefined ? {} : { after: topic(change.after) }),
                node: topicOf(change.node, change.track),
              },
            ];
          case "add-track":
            return [
              {
                type: change.type,
                ...(change.afterTrack === undefined
                  ? {}
                  : { afterTrack: chapter(change.afterTrack) }),
                track: {
                  id: chapter(change.track.id),
                  title: named(change.track.id, change.track.title),
                  ...written("summary", change.track.summary),
                  nodes: change.track.nodes.map((node) => topicOf(node, change.track.id)),
                },
              },
            ];
          case "rename":
            return [
              {
                type: change.type,
                id: topic(change.id),
                newId: topic(change.newId),
                ...(change.title === undefined
                  ? {}
                  : { title: named(change.newId, change.title, home.get(change.newId)) }),
              },
            ];
          case "retire":
            return [
              {
                type: change.type,
                id: table.handleOf("topic", change.id) ?? chapter(change.id),
              },
            ];
          case "move":
            return [
              {
                type: change.type,
                id: topic(change.id),
                toTrack: chapter(change.toTrack),
                ...(change.after === undefined ? {} : { after: topic(change.after) }),
              },
            ];
          case "reorder":
            return [
              {
                type: change.type,
                track: chapter(change.track),
                order: change.order.map(topic),
              },
            ];
          case "requires":
            return [
              {
                type: change.type,
                id: topic(change.id),
                requires: isPrivate ? KEPT_PRIVATE : change.requires.map(topic),
              },
            ];
          default:
            // learn-rig works the parts out again.
            return [];
        }
      }),
      depths: updateDepths(rig).map(({ track, level }) => ({
        chapter: chapter(track),
        depth: level,
      })),
      pages: (set.sources ?? []).flatMap(({ node, planned }) => pagesOf(node, planned)),
      ...(isPrivate || leftOut === undefined ? {} : { leftOut }),
    };
  };
  const pending = waiting();

  const outline: OpenWebOutline = {
    title: named(manifest.id, manifest.title),
    ...(learner.goal === undefined ? {} : { goal: learner.goal }),
    ...(learner.prior === undefined ? {} : { prior: learner.prior }),
    ...(learner.time === undefined ? {} : { time: learner.time }),
    ...written("persona", learner.persona),
    comparisons: bridges.map(({ id, familiar }) => ({
      id: table.add("comparison", id),
      familiar,
    })),
    depths: levels.map(({ label, guidance }, index) => ({
      id: levelId(index),
      label: named(levelId(index).toLowerCase(), label),
      ...written("guidance", guidance),
    })),
    chapters: inScope.map((track) => ({
      id: table.add("chapter", track.id),
      title: named(track.id, track.title),
      ...written("summary", track.summary),
      depths: levels
        .map((_, index) => levelId(index))
        .filter((level) => phases.some((part) => partCovers(part, { track: track.id, level }))),
      topics: track.nodes.filter(({ retired }) => !retired).map((node) => topicOf(node, track.id)),
    })),
    ...(pending === undefined ? {} : { waiting: pending }),
    pages: inScope.flatMap(({ nodes }) =>
      nodes.flatMap(({ id, retired }) =>
        retired ? [] : pagesOf(id, rig.content.get(id)?.planned ?? []),
      ),
    ),
    startingPages: startPages,
    allowedSites: sourcePolicy.web.domains,
    avoidedSites: rig.research?.avoid ?? [],
  };
  return {
    outline,
    table,
    text: stringify(outline, { lineWidth: 0, aliasDuplicateObjects: false }),
  };
}

/**
 * Refuses an open-web run on a course with private sources, unless the learner agreed to exactly
 * the names it would use.
 */
export async function openWebProblems(
  rig: Rig,
  scope: OpenWebScope,
  agreement: NamesAgreement,
): Promise<OpProblem[]> {
  const { state, digest } = await checkNames(rig, scope, agreement);
  return state === "agreed"
    ? []
    : [
        {
          exitCode: 3,
          message:
            state === "missing"
              ? `web research needs your agreement to share names from this rig; add --share-names ${digest}, or use --no-research to work only with the rig's own sources`
              : "the names in this rig changed since you agreed to share them; run the command again",
        },
      ];
}

/** The digest for a step that uses names a run of the same command just wrote or was given. */
export async function agreedNames(
  rig: Rig,
  scope: OpenWebScope,
  keepPrivate?: readonly string[],
): Promise<NamesAgreement> {
  if (!hasPrivateSources(rig)) return {};
  const kept = [...(keepPrivate ?? [])];
  const { digest } = await checkNames(rig, scope, { keepPrivate: kept });
  return { shareNames: digest, ...(kept.length === 0 ? {} : { keepPrivate: kept }) };
}

/** Topics that a search on the web may look for: the ones whose names are shared. */
export function searchableTopics(
  rig: Rig,
  scope: OpenWebScope,
  { keepPrivate }: NamesAgreement,
): (id: string) => boolean {
  if (!hasPrivateSources(rig)) return () => true;
  const names = sharedNames(openWebNames(rig, scope), keepPrivate);
  const topics = new Set(names.flatMap(({ kind, id }) => (kind === "topic" ? [id] : [])));
  return (id) => topics.has(id);
}

export interface MappedChanges {
  readonly changes: readonly Change[];
  readonly depths: readonly ChapterDepth[];
  readonly diagnostics: readonly Diagnostic[];
}

const TITLE_FIELDS = ["title", "summary"] as const;
type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Turns the changes an open run wrote back into ones about the course's own ids. New chapters and
 * topics get an id the course doesn't have; one the run took over from the waiting changes keeps
 * its id, and gets back what the run could not see of it.
 */
export function mapHandles(
  input: { readonly changes: readonly unknown[]; readonly depths?: readonly unknown[] },
  table: HandleTable,
  rig: Rig,
): MappedChanges {
  const diagnostics: Diagnostic[] = [];
  const fail = (code: string, field: string, message: string) => {
    diagnostics.push(error(code, CHANGE_SET_FILE, field, message));
    return undefined;
  };
  const known: Record<"chapter" | "topic", Set<string>> = {
    chapter: new Set(rig.curriculum?.tracks.map(({ id }) => id)),
    topic: new Set([
      ...rig.content.keys(),
      ...(rig.curriculum?.tracks ?? []).flatMap(({ nodes }) =>
        nodes.flatMap(({ id, formerly }) => [id, ...formerly]),
      ),
    ]),
  };
  /** What the run's own names mean. */
  const defined = { chapter: new Map<string, string>(), topic: new Map<string, string>() };
  /** Topics the run renamed: a later change may still use the old handle. */
  const renamed = new Map<string, string>();
  const waiting = waitingEntries(rig);
  /** The run can't see which topics come first, so taken-over ones keep theirs. */
  const hidden = hasPrivateSources(rig);
  const restored = new Set<string>();

  const refer = (kind: "chapter" | "topic", value: unknown, field: string) => {
    if (typeof value !== "string") return value;
    const own = defined[kind].get(value);
    if (own !== undefined) return own;
    const id = table.isWaiting(value) ? undefined : table.idOf(kind, value);
    if (id !== undefined) return kind === "topic" ? (renamed.get(id) ?? id) : id;
    return fail(
      "designer.handle.unknown",
      field,
      table.isWaiting(value)
        ? `\`${value}\` only waits for approval; add it again before you refer to it`
        : `\`${value}\` is not a ${kind} in ${OUTLINE_FILE}, and no earlier change adds it`,
    );
  };
  const define = (kind: "chapter" | "topic", value: unknown, field: string) => {
    if (typeof value !== "string") return value;
    if (defined[kind].has(value)) {
      return fail("designer.handle.unknown", field, `\`${value}\` is added twice`);
    }
    const old = table.isWaiting(value) ? table.idOf(kind, value) : undefined;
    if (old === undefined && HANDLE.test(value)) {
      return fail(
        "designer.handle.unknown",
        field,
        `\`${value}\` can't name a new ${kind}; suggest an id made from its title`,
      );
    }
    const id = freeId(old ?? toContentId(value, kind), known[kind]);
    known[kind].add(id);
    defined[kind].set(value, id);
    return id;
  };
  const list = (value: unknown, field: string) =>
    Array.isArray(value)
      ? value.map((item, index) => refer("topic", item, `${field}[${index}]`))
      : value;
  /** Gives a taken-over entry what the run could not see, and refuses the placeholder elsewhere. */
  const restore = (entry: Fields, old: Fields | undefined, field: string): Fields => {
    const next = { ...entry };
    for (const key of TITLE_FIELDS) {
      if (next[key] === undefined || next[key] === KEPT_PRIVATE) {
        if (old?.[key] !== undefined) {
          next[key] = old[key];
        } else if (next[key] === KEPT_PRIVATE) {
          fail("designer.changeSet.field", `${field}.${key}`, `write a ${key}, or leave it out`);
        }
      }
    }
    return next;
  };
  const topic = (value: unknown, field: string): unknown => {
    if (!isFields(value)) return value;
    const id = define("topic", value.id, `${field}.id`);
    const old = typeof id === "string" ? waiting.topics.get(id) : undefined;
    const next: Fields = { ...restore(value, old, field), id };
    if (value.requires !== undefined) {
      next.requires = list(value.requires, `${field}.requires`);
    } else if (hidden && Array.isArray(old?.requires)) {
      next.requires = old.requires;
      if (typeof id === "string") restored.add(id);
    }
    return next;
  };

  const changes: Change[] = [];
  for (const [index, raw] of input.changes.entries()) {
    const at = `changes[${index}]`;
    const before = diagnostics.length;
    if (!isFields(raw)) {
      fail("designer.changeSet.field", at, "each change must be a mapping with a `type`");
      continue;
    }
    if (raw.type === "add-phase") {
      const message = "leave out `add-phase`; name chapters to go deeper in under `depths`";
      fail("designer.changeSet.field", `${at}.type`, message);
      continue;
    }
    const next: Fields = { ...raw };
    const set = (key: string, kind: "chapter" | "topic") => {
      if (next[key] !== undefined) next[key] = refer(kind, next[key], `${at}.${key}`);
    };
    switch (raw.type) {
      case "add":
        set("track", "chapter");
        set("after", "topic");
        next.node = topic(raw.node, `${at}.node`);
        break;
      case "add-track": {
        set("afterTrack", "chapter");
        if (!isFields(raw.track)) break;
        const id = define("chapter", raw.track.id, `${at}.track.id`);
        const old = typeof id === "string" ? waiting.chapters.get(id) : undefined;
        const { nodes } = raw.track;
        next.track = {
          ...restore(raw.track, old, `${at}.track`),
          id,
          nodes: Array.isArray(nodes)
            ? nodes.map((node, n) => topic(node, `${at}.track.nodes[${n}]`))
            : nodes,
        };
        break;
      }
      case "retire": {
        const isChapter =
          typeof raw.id === "string" &&
          (defined.chapter.has(raw.id) || table.idOf("chapter", raw.id) !== undefined);
        set("id", isChapter ? "chapter" : "topic");
        break;
      }
      case "rename": {
        const old = refer("topic", raw.id, `${at}.id`);
        next.id = old;
        next.newId = define("topic", raw.newId, `${at}.newId`);
        if (next.title === KEPT_PRIVATE) {
          const title = typeof next.newId === "string" ? waiting.titles.get(next.newId) : undefined;
          if (title === undefined) delete next.title;
          else next.title = title;
        }
        if (typeof old === "string" && typeof next.newId === "string") {
          for (const names of [defined.topic, renamed]) {
            for (const [name, id] of names) if (id === old) names.set(name, next.newId);
          }
          renamed.set(old, next.newId);
        }
        break;
      }
      case "move":
        set("id", "topic");
        set("toTrack", "chapter");
        set("after", "topic");
        break;
      case "reorder":
        set("track", "chapter");
        next.order = list(raw.order, `${at}.order`);
        break;
      case "requires": {
        const id = refer("topic", raw.id, `${at}.id`);
        next.id = id;
        next.requires =
          raw.requires === KEPT_PRIVATE && typeof id === "string"
            ? waiting.requires.get(id)
            : list(raw.requires, `${at}.requires`);
        break;
      }
    }
    if (diagnostics.length > before) continue;
    const parsed = changeSchema.safeParse(next);
    if (parsed.success) {
      changes.push(parsed.data);
      continue;
    }
    for (const issue of parsed.error.issues.slice(0, 5)) {
      const where = issue.path.map((part) =>
        typeof part === "number" ? `[${part}]` : `.${String(part)}`,
      );
      fail("designer.changeSet.field", `${at}${where.join("")}`, issue.message);
    }
  }

  // A topic that comes first may not have been taken over.
  const present = new Set([
    ...(rig.curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map(({ id }) => id)),
    ...defined.topic.values(),
  ]);
  for (const change of changes) {
    const nodes =
      change.type === "add" ? [change.node] : change.type === "add-track" ? change.track.nodes : [];
    for (const node of nodes) {
      if (restored.has(node.id)) node.requires = node.requires.filter((id) => present.has(id));
    }
  }

  const depths: ChapterDepth[] = [];
  const levels = rig.manifest.levels.map((_, index) => levelId(index));
  for (const [index, raw] of (input.depths ?? []).entries()) {
    const at = `depths[${index}]`;
    const before = diagnostics.length;
    const entry: Fields = isFields(raw) ? raw : {};
    const track = refer("chapter", entry.chapter, `${at}.chapter`);
    const level = levels.find((id) => id === entry.depth);
    if (level === undefined) {
      const message = `\`depth\` must be one of ${levels.join(", ")}`;
      fail("designer.handle.unknown", `${at}.depth`, message);
    }
    if (diagnostics.length > before) continue;
    if (typeof track === "string" && level !== undefined) {
      depths.push({ track, level });
    } else {
      fail("designer.changeSet.field", at, "give a `chapter` and a `depth`");
    }
  }
  return { changes, depths, diagnostics };
}

/** What the waiting changes say, by the ids they add or change. */
function waitingEntries(rig: Rig) {
  const topics = new Map<string, Fields>();
  const chapters = new Map<string, Fields>();
  const titles = new Map<string, string>();
  const requires = new Map<string, readonly string[]>();
  for (const change of rig.curriculum?.pendingChangeSet?.changes ?? []) {
    if (change.type === "add") topics.set(change.node.id, change.node);
    if (change.type === "requires") requires.set(change.id, change.requires);
    if (change.type === "rename" && change.title !== undefined) {
      titles.set(change.newId, change.title);
    }
    if (change.type !== "add-track") continue;
    chapters.set(change.track.id, change.track);
    for (const node of change.track.nodes) topics.set(node.id, node);
  }
  return { topics, chapters, titles, requires };
}

/** Problems as an open run may read them: with handles where they name the course's own ids. */
export function withHandles(
  diagnostics: readonly Diagnostic[],
  table: HandleTable,
): readonly Diagnostic[] {
  const handle = (id: string) => table.handleOf("topic", id) ?? table.handleOf("chapter", id);
  const hide = (text: string) =>
    text
      .replace(/`([a-z0-9-]+)`/g, (whole, id: string) => {
        const found = handle(id);
        return found === undefined ? whole : `\`${found}\``;
      })
      .replace(/\bnodes\/([a-z0-9-]+)\//g, (_whole, id: string) => `nodes/${handle(id) ?? id}/`);
  return diagnostics.map((problem) => ({
    ...problem,
    file: hide(problem.file),
    field: hide(problem.field),
    message: hide(problem.message),
  }));
}
