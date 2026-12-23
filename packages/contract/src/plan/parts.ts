import { rigCoverage } from "../coverage/coverage.js";
import { phaseStates } from "../coverage/phases.js";
import { missingScenarioLayers } from "../coverage/practice.js";
import { levelId, levelIndex } from "../ids.js";
import type { Rig } from "../model.js";
import type { Track } from "../schemas/curriculum.js";
import { contentOpSchema, type PhaseDef } from "../schemas/manifest.js";
import { freeId, MAX_SLUG_LENGTH } from "../slug.js";

/** Rules for the parts of a course's build order (FEAT-025). A part is a phase in `rig.yaml`. */

const isLessonPart = (part: PhaseDef) => part.op === "author" && part.args.bridgesOnly !== true;
const isChallengePart = (part: PhaseDef) => part.op === "assess" && part.args.what === "scenarios";
const depthOf = (level: string | undefined) => levelIndex(level ?? "L0") ?? 0;

/** A part without a chapter list covers every chapter. */
export function coversChapter(part: PhaseDef, chapter: string): boolean {
  return part.args.tracks === undefined || part.args.tracks.includes(chapter);
}

/** The depths the parts plan lessons for in a chapter, shallowest first. */
export function plannedDepths(parts: readonly PhaseDef[], chapter: string): number[] {
  const depths = parts
    .filter((part) => isLessonPart(part) && coversChapter(part, chapter))
    .flatMap(({ args }) => (args.level === undefined ? [] : [depthOf(args.level)]));
  return [...new Set(depths)].sort((a, b) => a - b);
}

/** The part without a chapter, or undefined when it has no other one left. */
export function withoutChapter(
  part: PhaseDef,
  chapter: string,
  chapters: readonly string[],
): PhaseDef | undefined {
  // An empty list is never kept: without a list, a part covers every chapter.
  const tracks = (part.args.tracks ?? chapters).filter((id) => id !== chapter);
  return tracks.length === 0 ? undefined : { ...part, args: { ...part.args, tracks } };
}

/**
 * The parts after a chapter loses a depth and every deeper one. Its challenge stays: it moves to
 * the next challenge part at a depth the chapter keeps, or gets a part of its own.
 */
export function dropDepth(
  parts: readonly PhaseDef[],
  chapter: Pick<Track, "id" | "title">,
  depth: number,
  chapters: readonly string[],
): PhaseDef[] {
  const affected = (part: PhaseDef) =>
    part.args.level !== undefined &&
    depthOf(part.args.level) >= depth &&
    coversChapter(part, chapter.id);
  const deepestLeft = Math.max(0, ...plannedDepths(parts, chapter.id).filter((d) => d < depth));
  const out: (PhaseDef | undefined)[] = parts.map((part) =>
    affected(part) ? withoutChapter(part, chapter.id, chapters) : part,
  );
  const hasChallenge = () =>
    out.some(
      (part) => part !== undefined && isChallengePart(part) && coversChapter(part, chapter.id),
    );
  const added = new Map<number, PhaseDef>();
  for (const [index, part] of parts.entries()) {
    if (!isChallengePart(part) || !affected(part) || hasChallenge() || added.size > 0) {
      continue;
    }
    const next = out.findIndex(
      (later, at) =>
        at > index &&
        later !== undefined &&
        isChallengePart(later) &&
        depthOf(later.args.level) < depth,
    );
    const target = out[next];
    if (target !== undefined) {
      const tracks = [...(target.args.tracks ?? []), chapter.id];
      out[next] = { ...target, args: { ...target.args, tracks } };
      continue;
    }
    const level = levelId(deepestLeft);
    const id = freeId(
      `${part.id.slice(0, MAX_SLUG_LENGTH).replace(/-+$/, "")}-${level.toLowerCase()}`,
      new Set(parts.map((other) => other.id)),
    );
    const title =
      out[index] === undefined ? part.title : `${part.title}: ${chapter.title}`.slice(0, 200);
    added.set(index, {
      ...part,
      id,
      title,
      args: { ...part.args, level, tracks: [chapter.id] },
    });
  }
  return out.flatMap((part, index) =>
    [part, added.get(index)].filter((entry) => entry !== undefined),
  );
}

/** Ids of the parts that have written something. */
export function startedParts(rig: Rig): ReadonlySet<string> {
  const states = phaseStates(rig, rigCoverage(rig), { availableOps: contentOpSchema.options });
  return new Set(
    states
      // A part with nothing to do yet counts as done, but it hasn't started.
      .filter(
        ({ state, done, total }) =>
          done > 0 || state === "partial" || (state === "done" && total > 0),
      )
      .map(({ id }) => id),
  );
}

/** True when the first part writes `L0` lessons, which every other part needs. */
export function startsWithBase(parts: readonly PhaseDef[]): boolean {
  const first = parts[0];
  return first !== undefined && isLessonPart(first) && first.args.level === "L0";
}

export interface UnmetNeed {
  readonly part: PhaseDef;
  readonly chapter: Track;
  readonly level: string;
}

/** The lesson depth a part needs before it can start, or undefined when it needs none. */
function neededLevel({ op, args }: PhaseDef): string | undefined {
  if (op === "author") {
    const depth = depthOf(args.level);
    if (args.bridgesOnly === true) return levelId(depth);
    return depth === 0 ? undefined : levelId(depth - 1);
  }
  return args.what === "scenarios" ? (args.level ?? "L0") : args.level;
}

/** Parts that need lessons which no earlier part writes and which aren't written yet, by key. */
export function unmetNeeds(rig: Rig): ReadonlyMap<string, UnmetNeed> {
  const out = new Map<string, UnmetNeed>();
  const parts = rig.manifest.phases;
  const chapters = (rig.curriculum?.tracks ?? []).filter(({ retired }) => !retired);
  for (const [index, part] of parts.entries()) {
    const level = neededLevel(part);
    if (level === undefined) continue;
    for (const chapter of chapters) {
      if (!coversChapter(part, chapter.id)) continue;
      const planned = plannedDepths(parts.slice(0, index), chapter.id).includes(depthOf(level));
      if (!planned && missingScenarioLayers(rig, chapter, level).length > 0) {
        out.set(`${part.id} ${chapter.id} ${level}`, { part, chapter, level });
      }
    }
  }
  return out;
}

/** The chapters a removed part leaves without its lessons or practice. */
export function chaptersLosing(
  removed: PhaseDef,
  left: readonly PhaseDef[],
  chapters: readonly Track[],
): Track[] {
  const same = left.filter(
    ({ op, args }) =>
      op === removed.op &&
      args.what === removed.args.what &&
      args.level === removed.args.level &&
      (args.bridgesOnly === true) === (removed.args.bridgesOnly === true),
  );
  return chapters.filter(
    ({ id }) => coversChapter(removed, id) && !same.some((part) => coversChapter(part, id)),
  );
}
