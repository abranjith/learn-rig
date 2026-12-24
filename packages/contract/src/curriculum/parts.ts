import { expectedLayer } from "../coverage/applicability.js";
import { levelId, levelIndex } from "../ids.js";
import type { Rig } from "../model.js";
import { coversChapter } from "../plan/parts.js";
import type { Curriculum, Track } from "../schemas/curriculum.js";
import type { PhaseDef } from "../schemas/manifest.js";
import { freeId, MAX_SLUG_LENGTH } from "../slug.js";
import type { ApplyChangeSetResult } from "./apply-change-set.js";
import { previewUpdate } from "./apply-update.js";

/** Which parts of a course an update adds, and which topics it needs sources for. Pure. */

export interface ChapterDepth {
  readonly track: string;
  /** A level id such as `L1`. */
  readonly level: string;
}

/**
 * True when a part writes the lessons of a chapter at a depth. A part that writes only
 * comparisons covers no depth.
 */
export function partCovers(
  phase: Pick<PhaseDef, "op" | "args">,
  { track, level }: ChapterDepth,
): boolean {
  return (
    phase.op === "author" &&
    phase.args.level === level &&
    phase.args.bridgesOnly !== true &&
    (phase.args.tracks === undefined || phase.args.tracks.includes(track))
  );
}

const depthOf = (level: string) => levelIndex(level) ?? 0;
const cut = (text: string, length: number) => text.slice(0, length).trimEnd();
const active = (curriculum: Curriculum | undefined): Track[] =>
  (curriculum?.tracks ?? []).filter(({ retired }) => !retired);

/**
 * The parts an update needs so that its lessons get written: one lesson part per depth, from
 * shallow to deep, for the chapters no part covers there, then challenges and flashcards for new
 * chapters when the course has such parts. A lesson waits for the depth below it, so a depth
 * brings every shallower one. A chapter with new topics and no requested depth gets `L0`.
 */
export function deriveParts(
  rig: Rig,
  after: Curriculum,
  depths: readonly ChapterDepth[],
): PhaseDef[] {
  const parts = rig.manifest.phases;
  const known = new Set(
    (rig.curriculum?.tracks ?? []).flatMap(({ id, nodes }) => [
      id,
      ...nodes.flatMap((node) => [node.id, ...node.formerly]),
    ]),
  );
  const chapters = active(after);
  const wanted = new Map<string, number>();
  for (const { id, nodes } of chapters) {
    const levels = depths.filter(({ track }) => track === id).map(({ level }) => depthOf(level));
    const isNew = ({ id: node, retired, role, formerly }: Track["nodes"][number]) =>
      !retired && role !== "boss" && ![node, ...formerly].some((old) => known.has(old));
    if (levels.length === 0 && nodes.some(isNew)) levels.push(0);
    if (levels.length > 0) wanted.set(id, Math.max(...levels));
  }
  const used = new Set(parts.map(({ id }) => id));
  const add = (id: string, title: string, rest: Pick<PhaseDef, "op" | "args">): PhaseDef => {
    const free = freeId(cut(id, MAX_SLUG_LENGTH).replace(/-+$/, ""), used);
    used.add(free);
    return { id: free, title: cut(title, 200), ...rest };
  };

  const out: PhaseDef[] = [];
  for (let depth = 0; depth <= Math.max(-1, ...wanted.values()); depth += 1) {
    const level = levelId(depth);
    const uncovered = chapters.filter(
      ({ id }) =>
        (wanted.get(id) ?? -1) >= depth &&
        !parts.some((part) => partCovers(part, { track: id, level })),
    );
    if (uncovered.length === 0) continue;
    const ids = uncovered.map(({ id }) => id);
    const label = rig.manifest.levels[depth]?.label ?? level;
    const title = `${label}: ${uncovered.map((chapter) => chapter.title).join(", ")}`;
    out.push(
      add(`${level.toLowerCase()}-${ids.join("-")}`, title, {
        op: "author",
        args: { level, tracks: ids },
      }),
    );
  }
  for (const [what, title] of [
    ["scenarios", "Challenges"],
    ["cards", "Flashcards"],
  ] as const) {
    const same = parts.filter(({ op, args }) => op === "assess" && args.what === what);
    if (same.length === 0) continue;
    for (const chapter of chapters) {
      if (known.has(chapter.id) || same.some((part) => coversChapter(part, chapter.id))) continue;
      out.push(
        add(`${what}-${chapter.id}`, `${title}: ${chapter.title}`, {
          op: "assess",
          args: { what, tracks: [chapter.id] },
        }),
      );
    }
  }
  return out;
}

/** The depths the lesson parts of the pending change set add, by chapter. */
export function updateDepths(rig: Rig): ChapterDepth[] {
  return (rig.curriculum?.pendingChangeSet?.changes ?? []).flatMap((change) => {
    if (change.type !== "add-phase") return [];
    const { op, args } = change.phase;
    if (op !== "author" || args.bridgesOnly === true || args.level === undefined) return [];
    const { level } = args;
    return (args.tracks ?? []).map((track) => ({ track, level }));
  });
}

export interface TopicLevels {
  readonly id: string;
  readonly reason: "new" | "deeper";
  /** The lessons the update adds that aren't written yet. */
  readonly levels: readonly string[];
}

export interface UpdateScope {
  readonly track: string;
  readonly nodes: readonly TopicLevels[];
}

/** Lessons that are planned for each topic: expected at the depth, and a part covers it. */
export function plannedLevels(rig: Rig): Map<string, string[]> {
  return new Map(
    active(rig.curriculum).flatMap((track) =>
      track.nodes
        .filter(({ retired }) => !retired)
        .map((node) => [
          node.id,
          rig.manifest.levels
            .map((_, index) => levelId(index))
            .filter(
              (level) =>
                expectedLayer(node, level) &&
                rig.manifest.phases.some((part) => partCovers(part, { track: track.id, level })),
            ),
        ]),
    ),
  );
}

/** Ids after the set → ids before it, for the topics it renames. */
export const formerIds = ({ renames }: Pick<ApplyChangeSetResult, "renames">) =>
  new Map(renames.map(({ from, to }) => [to, from]));

/** The lessons an update adds to each topic that stays or is new, by the topic's new id. */
export function addedLevels(
  rig: Rig,
  { after, result }: ReturnType<typeof previewUpdate>,
): Map<string, string[]> {
  const before = plannedLevels(rig);
  const former = formerIds(result);
  return new Map(
    [...plannedLevels(after)].map(([id, levels]) => {
      const old = before.get(former.get(id) ?? id) ?? [];
      const written = new Set(after.content.get(id)?.layers.map(({ level }) => levelId(level)));
      return [id, levels.filter((level) => !old.includes(level) && !written.has(level))];
    }),
  );
}

/**
 * The topics an update needs sources for, by chapter: new ones, and ones in a chapter that a new
 * part takes deeper. Challenge topics are left out. Empty without a pending set, and when the set
 * no longer applies.
 */
export function updateResearchScope(rig: Rig, preview = previewUpdate(rig)): UpdateScope[] {
  if (rig.curriculum?.pendingChangeSet === undefined || preview.result.diagnostics.length > 0) {
    return [];
  }
  const { after, result } = preview;
  const former = formerIds(result);
  const known = new Set(rig.curriculum.tracks.flatMap(({ nodes }) => nodes.map(({ id }) => id)));
  const added = addedLevels(rig, preview);
  const parts = new Set(rig.manifest.phases.map(({ id }) => id));
  const newParts = after.manifest.phases.filter(({ id }) => !parts.has(id));
  return active(after.curriculum).flatMap((track) => {
    const nodes = track.nodes.flatMap((node): TopicLevels[] => {
      if (node.retired || node.role === "boss") return [];
      const levels = added.get(node.id) ?? [];
      if (!known.has(former.get(node.id) ?? node.id)) {
        return [{ id: node.id, reason: "new", levels }];
      }
      const deeper = levels.some((level) =>
        newParts.some((part) => partCovers(part, { track: track.id, level })),
      );
      return deeper ? [{ id: node.id, reason: "deeper", levels }] : [];
    });
    return nodes.length === 0 ? [] : [{ track: track.id, nodes }];
  });
}
