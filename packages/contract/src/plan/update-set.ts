import { expectedLayer } from "../coverage/applicability.js";
import { previewUpdate } from "../curriculum/apply-update.js";
import { type ChapterDepth, deriveParts, partCovers, updateDepths } from "../curriculum/parts.js";
import { levelId, levelIndex } from "../ids.js";
import type { Rig } from "../model.js";
import type { Change, ChangeSet } from "../schemas/change-set.js";
import type { Track } from "../schemas/curriculum.js";

/**
 * Exact edits of the changes that wait for approval (FEAT-030). Pure: they return a new change
 * set, or why the edit can't be made.
 */

export type SetEdit =
  | {
      /** Undefined when no change is left. */
      readonly set: ChangeSet | undefined;
      readonly message: string;
    }
  | { readonly code: string; readonly message: string };

/** The course with other waiting changes, or none. */
export function withSet(rig: Rig, set: ChangeSet | undefined): Rig {
  if (rig.curriculum === undefined) return rig;
  const { pendingChangeSet: _old, ...curriculum } = rig.curriculum;
  return {
    ...rig,
    curriculum: set === undefined ? curriculum : { ...curriculum, pendingChangeSet: set },
  };
}

const quote = (title: string) => `"${title}"`;
const isPart = ({ type }: Change) => type === "add-phase";
const STALE = {
  code: "plan.update.stale",
  message:
    "The waiting changes no longer fit the course. Drop them, or describe what you want again.",
};

/** The course after the outline changes of a set, without its parts and sources. */
function outlineAfter(rig: Rig, changes: readonly Change[]) {
  const { after, result } = previewUpdate(withSet(rig, { note: "-", changes: [...changes] }));
  return result.diagnostics.length > 0 ? undefined : after.curriculum;
}

const activeTracks = (tracks: readonly Track[]) => tracks.filter(({ retired }) => !retired);

const partChanges = (parts: ReturnType<typeof deriveParts>): Change[] =>
  parts.map((phase) => ({ type: "add-phase", phase }));

export interface Deepen {
  readonly tracks: readonly string[];
  /** A level id such as `L1`; each chapter's next depth when absent. */
  readonly to?: string | undefined;
  /** No sources are looked for, so approval doesn't ask for any. */
  readonly noResearch?: boolean | undefined;
}

/** Plans deeper lessons for chapters, with the changes that already wait. */
export function deepenUpdate(rig: Rig, { tracks, to, noResearch }: Deepen): SetEdit {
  const set = rig.curriculum?.pendingChangeSet;
  const { after, result } = previewUpdate(rig);
  if (result.diagnostics.length > 0) return STALE;
  const levels = rig.manifest.levels.map(({ label }, index) => ({ id: levelId(index), label }));
  const target = to === undefined ? undefined : levels.find(({ id }) => id === to);
  if (to !== undefined && target === undefined) {
    const offered = levels.map(({ id, label }) => `${label} (${id})`).join(", ");
    return {
      code: "plan.depth.unknown",
      message: `This course has no depth ${to}. Its depths are ${offered}.`,
    };
  }
  const chapters = activeTracks(after.curriculum?.tracks ?? []);
  const wanted: { readonly depth: ChapterDepth; readonly title: string }[] = [];
  for (const id of new Set(tracks)) {
    const chapter = chapters.find((track) => track.id === id);
    if (chapter === undefined) {
      return {
        code: "plan.chapter.unknown",
        message: `There is no chapter ${quote(id)} in this course.`,
      };
    }
    const open = levels.filter(
      (level) =>
        !after.manifest.phases.some((part) => partCovers(part, { track: id, level: level.id })),
    );
    const level = target ?? open[0];
    if (level === undefined || open.length === 0) {
      return {
        code: "plan.depth.covered",
        message: `${chapter.title} already has every depth this course offers`,
      };
    }
    if (!open.includes(level)) {
      return {
        code: "plan.depth.covered",
        message: `${chapter.title} already has ${level.label} (${level.id})`,
      };
    }
    wanted.push({ depth: { track: id, level: level.id }, title: chapter.title });
  }
  const changes = (set?.changes ?? []).filter((change) => !isPart(change));
  const outline = outlineAfter(rig, changes);
  if (outline === undefined) return STALE;
  const depths = [...updateDepths(rig), ...wanted.map(({ depth }) => depth)];
  const titles = wanted.map(({ title }) => title);
  const { sources, ...rest } = set ?? { note: `Go deeper: ${titles.join(", ")}`.slice(0, 2000) };
  const kept = noResearch === true ? sources : (sources ?? []);
  return {
    set: {
      ...rest,
      changes: [...changes, ...partChanges(deriveParts(rig, outline, depths))],
      ...(kept === undefined ? {} : { sources: kept }),
    },
    message: `Planned deeper lessons for ${titles.map(quote).join(", ")}.`,
  };
}

/** The ids a topic of the set had before the set's own renames, the first one last. */
function formerNames(changes: readonly Change[], id: string): Set<string> {
  const names = new Set([id]);
  let current = id;
  for (const change of changes.toReversed()) {
    if (change.type === "rename" && change.newId === current) {
      current = change.id;
      names.add(current);
    }
  }
  return names;
}

/** True when a part for the chapter at this depth would still write a lesson. */
function writesLessons(rig: Rig, tracks: readonly Track[], { track, level }: ChapterDepth) {
  const depth = levelIndex(level);
  return tracks.some(
    ({ id, retired, nodes }) =>
      id === track &&
      !retired &&
      nodes.some(
        (node) =>
          expectedLayer(node, level) &&
          ![node.id, ...node.formerly].some((name) =>
            rig.content.get(name)?.layers.some((layer) => layer.level === depth),
          ),
      ),
  );
}

/**
 * Takes a topic or chapter that the waiting changes add out of them again, with its sources, its
 * place in new parts and the prerequisites on it.
 */
export function removeNew(rig: Rig, id: string): SetEdit {
  const set = rig.curriculum?.pendingChangeSet;
  const names = formerNames(set?.changes ?? [], id);
  const gone = new Set<string>();
  /** Removed topic → what it needed, which its dependants need instead. */
  const needs = new Map<string, readonly string[]>();
  /** Removed topic or chapter → what it followed. */
  const followed = new Map<string, string | undefined>();
  let title: string | undefined;
  let chapter = false;
  for (const change of set?.changes ?? []) {
    if (change.type === "add") {
      if (!names.has(change.node.id) && !gone.has(change.track)) continue;
      title ??= change.node.title;
      gone.add(change.node.id);
      needs.set(change.node.id, change.node.requires);
      followed.set(change.node.id, change.after);
    } else if (change.type === "add-track") {
      const { track } = change;
      const own = track.nodes.find((node) => names.has(node.id));
      if (names.has(track.id)) {
        title = track.title;
        chapter = true;
        followed.set(track.id, change.afterTrack);
        for (const node of [track, ...track.nodes]) gone.add(node.id);
        for (const node of track.nodes) needs.set(node.id, node.requires);
      } else if (own !== undefined) {
        if (own.role !== "concept") {
          const role = own.role === "overview" ? "overview" : "challenge";
          return {
            code: "plan.topic.role",
            message: `${quote(own.title)} is the ${role} of ${quote(track.title)}, and every chapter keeps its ${role}. Remove the chapter instead.`,
          };
        }
        if (track.nodes.filter(({ role }) => role === "concept").length === 1) {
          return {
            code: "plan.topic.last",
            message: `${quote(own.title)} is the last topic of ${quote(track.title)}. Remove the chapter instead.`,
          };
        }
        title = own.title;
        gone.add(own.id);
        needs.set(own.id, own.requires);
      }
    } else if (change.type === "rename" && gone.has(change.id)) {
      gone.add(change.newId);
      needs.set(change.newId, needs.get(change.id) ?? []);
      followed.set(change.newId, followed.get(change.id));
    }
  }
  if (set === undefined || title === undefined) {
    return {
      code: "plan.update.unknown",
      message: `The waiting changes add no topic or chapter ${quote(id)}.`,
    };
  }

  const resolve = (topic: string, seen: ReadonlySet<string>): string[] =>
    !gone.has(topic)
      ? [topic]
      : (needs.get(topic) ?? []).flatMap((next) =>
          seen.has(next) ? [] : resolve(next, new Set([...seen, next])),
        );
  const freed = (own: string, requires: readonly string[]) =>
    [...new Set(requires.flatMap((topic) => resolve(topic, new Set([topic]))))].filter(
      (topic) => topic !== own,
    );
  const place = (after: string | undefined): string | undefined =>
    after !== undefined && gone.has(after) ? place(followed.get(after)) : after;
  const placed = <T extends object>(change: T, key: keyof T, after: string | undefined): T => {
    const { [key]: _old, ...rest } = change;
    return { ...rest, ...(after === undefined ? {} : { [key]: after }) } as T;
  };
  const before = new Map(
    rig.curriculum?.tracks.flatMap(({ nodes }) => nodes.map((node) => [node.id, node.requires])),
  );
  const changes = set.changes.flatMap((change): Change[] => {
    switch (change.type) {
      case "add": {
        if (gone.has(change.node.id)) return [];
        const node = { ...change.node, requires: freed(change.node.id, change.node.requires) };
        return [placed({ ...change, node }, "after", place(change.after))];
      }
      case "add-track": {
        if (gone.has(change.track.id)) return [];
        const nodes = change.track.nodes
          .filter((node) => !gone.has(node.id))
          .map((node) => ({ ...node, requires: freed(node.id, node.requires) }));
        const track = { ...change.track, nodes };
        return [placed({ ...change, track }, "afterTrack", place(change.afterTrack))];
      }
      case "requires": {
        if (gone.has(change.id)) return [];
        const requires = freed(change.id, change.requires);
        const old = before.get(change.id);
        const needless =
          requires.length !== change.requires.length &&
          old !== undefined &&
          [...old].sort().join() === [...requires].sort().join();
        return needless ? [] : [{ ...change, requires }];
      }
      case "reorder": {
        const order = change.order.filter((topic) => !gone.has(topic));
        const old = rig.curriculum?.tracks.find((track) => track.id === change.track)?.nodes;
        const now = (old ?? []).filter(({ retired }) => !retired).map((node) => node.id);
        const needless = order.length !== change.order.length && now.join() === order.join();
        return gone.has(change.track) || order.length === 0 || needless
          ? []
          : [{ ...change, order }];
      }
      case "move":
        return gone.has(change.id) || gone.has(change.toTrack)
          ? []
          : [placed(change, "after", place(change.after))];
      case "retire":
      case "rename":
        return gone.has(change.id) ? [] : [change];
      case "add-phase":
        break;
    }
    return [];
  });
  const removed = `Removed the ${chapter ? "chapter" : "topic"} ${quote(title)} from the waiting changes.`;
  const outline = outlineAfter(rig, changes);
  if (outline === undefined) {
    return {
      code: "plan.update.invalid",
      message: `The other waiting changes need ${quote(title)}. Describe what you want instead.`,
    };
  }
  const depths = updateDepths(rig).filter((depth) => writesLessons(rig, outline.tracks, depth));
  const next = [...changes, ...partChanges(deriveParts(rig, outline, depths))];
  if (next.length === 0) return { set: undefined, message: removed };
  const sources = set.sources?.filter(({ node }) => !gone.has(node));
  return {
    set: { ...set, changes: next, ...(sources === undefined ? {} : { sources }) },
    message: removed,
  };
}
