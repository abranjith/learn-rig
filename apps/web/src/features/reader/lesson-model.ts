import type { LayerResponse, NodeDetail } from "@learn-rig/contract";
import type { BeatMode, SourceEntry } from "@learn-rig/ui";
import { depthLabel } from "../../copy/depth.js";
import { lessonCopy, stageLearn, stageLearnStep } from "../../copy/lesson.js";
import { chaptersToPlan } from "../course/depth-plan.js";
import { type AvailableRig, writtenLevels } from "../course/types.js";
import { sourceEntry } from "./sources.js";

type Body = LayerResponse["body"];
type Beat = Body["beats"][number];
type Block = Beat["blocks"][number];
export type AnalogyBlock = Extract<Block, { kind: "analogy" }>;

export type StageId = "guess" | "learn" | "check" | "next";
export interface LessonStage {
  readonly id: StageId;
  readonly label: string;
  readonly anchor: string;
}

export const STAGE_ORDER: readonly StageId[] = ["guess", "learn", "check", "next"];
export const stageAnchor = (id: StageId) => `lesson-${id}`;

/** The lesson's stages in fixed order; Quick guess and Check yourself only when they have content. */
export function lessonStages({
  hunches,
  steps,
  questions,
  mode,
  stepIndex,
}: {
  hunches: number;
  steps: number;
  questions: number;
  mode: BeatMode;
  stepIndex?: number | undefined;
}): LessonStage[] {
  const stage = (id: StageId, label: string) => ({ id, label, anchor: stageAnchor(id) });
  const learn =
    mode === "step" && stepIndex !== undefined && steps > 0
      ? stageLearnStep(Math.min(Math.max(stepIndex, 0), steps - 1) + 1, steps)
      : stageLearn(steps);
  return [
    ...(hunches > 0 ? [stage("guess", lessonCopy.stageGuess)] : []),
    stage("learn", learn),
    ...(questions > 0 ? [stage("check", lessonCopy.stageCheck)] : []),
    stage("next", lessonCopy.stageNext),
  ];
}

/**
 * The current stage is the last visible one; with none visible, the last reached one; with
 * nothing reached, the first. Every stage before it is done.
 */
export function currentStage(
  stages: readonly LessonStage[],
  visible: ReadonlySet<StageId>,
  reached: ReadonlySet<StageId> = new Set(),
): { current: StageId; done: StageId[] } {
  const ids = stages.map(({ id }) => id);
  const last = (set: ReadonlySet<StageId>) => ids.filter((id) => set.has(id)).at(-1);
  const current = last(visible) ?? last(reached) ?? ids[0] ?? "learn";
  return { current, done: ids.slice(0, Math.max(ids.indexOf(current), 0)) };
}

export interface DepthOption {
  readonly id: string;
  readonly label: string;
  readonly written: boolean;
  readonly current: boolean;
}

/** One option per declared depth; none for challenges or topics with nothing written. */
export function depthOptions(
  levels: readonly { id: string; label: string }[],
  node: Pick<NodeDetail, "role" | "layers">,
  current: string,
): DepthOption[] {
  if (node.role === "boss" || node.layers.length === 0) return [];
  return levels.map(({ id }, index) => ({
    id,
    label: depthLabel(levels, index),
    written: node.layers.some(({ levelId }) => levelId === id),
    current: id === current,
  }));
}

export interface NumberedSource {
  readonly number: number;
  readonly entry: SourceEntry;
}

/** A step's sources, numbered by their position in the depth's source list. */
export function stepSources(
  cite: readonly string[],
  sources: LayerResponse["sources"],
): NumberedSource[] {
  const result: NumberedSource[] = [];
  const seen = new Set<string>();
  for (const id of cite) {
    const index = sources.findIndex((source) => source.id === id);
    const source = sources[index];
    if (!source || seen.has(id)) continue;
    seen.add(id);
    result.push({ number: index + 1, entry: sourceEntry(source) });
  }
  return result.sort((a, b) => a.number - b.number);
}

export interface LiftedAnalogy {
  readonly step: number;
  readonly block: AnalogyBlock;
}

/** Moves each step's top-level analogies to "Think of it like…"; nested ones stay in place. */
export function liftAnalogies(beats: readonly Beat[]): {
  beats: Beat[];
  analogies: LiftedAnalogy[];
} {
  const analogies: LiftedAnalogy[] = [];
  const lifted = beats.map((beat, index) => {
    const blocks = beat.blocks.filter((block) => {
      if (block.kind !== "analogy") return true;
      analogies.push({ step: index + 1, block });
      return false;
    });
    return blocks.length === beat.blocks.length ? beat : { ...beat, blocks };
  });
  return { beats: lifted, analogies };
}

export interface HandOff {
  /** `hidden`: the map still hides this topic, so the page must not name it. */
  readonly next?: { id: string; title: string; level: string; hidden?: true };
  readonly deeper?: string;
  /** With `plan`, no part covers that depth yet for these chapters. */
  readonly writeNext?: { id: string; label: string; plan?: readonly string[] };
  readonly end: boolean;
}

/** Whether the map hides a topic: the fog of game elements, or nothing when they are off. */
export type HiddenTopic = (id: string) => boolean;

/**
 * Game elements on: a topic is hidden until progress has loaded and while its `revealed` entry
 * is false, the same rule the course map uses. Off (`revealed` undefined): nothing is hidden.
 */
export function hiddenTopics(
  game: boolean,
  revealed: Readonly<Record<string, boolean>> | undefined,
): HiddenTopic {
  if (!game) return () => false;
  return (id) => (revealed ? revealed[id] === false : true);
}

/** The next topic in curriculum order with a written depth, skipping removed topics and challenges. */
export function nextTopic(rig: AvailableRig, current: string, hidden: HiddenTopic = () => false) {
  const sequence = rig.curriculum.tracks.flatMap((track) =>
    track.nodes.map((node) => ({ node, track })),
  );
  const currentIndex = sequence.findIndex(({ node }) => node.id === current);
  if (currentIndex < 0) return;
  for (const { node, track } of sequence.slice(currentIndex + 1)) {
    if (track.retired || node.retired || node.role === "boss") continue;
    const covered = rig.coverage.tracks
      .find(({ id }) => id === track.id)
      ?.nodes.find(({ id }) => id === node.id);
    const first = writtenLevels(rig.coverage, covered)[0];
    if (first)
      return {
        id: node.id,
        title: node.title,
        level: first.id,
        ...(hidden(node.id) ? { hidden: true as const } : {}),
      };
  }
}

/** What follows this depth: the next topic, a deeper written depth, or a depth to write. */
export function handOff(
  rig: AvailableRig,
  node: Pick<NodeDetail, "canonicalId" | "role" | "retired" | "layers">,
  level: string,
  hidden: HiddenTopic = () => false,
): HandOff {
  const next = nextTopic(rig, node.canonicalId, hidden);
  const index = rig.manifest.levels.findIndex(({ id }) => id === level);
  const following = index < 0 ? undefined : rig.manifest.levels[index + 1];
  const deeper = node.layers.some(({ levelId }) => levelId === following?.id)
    ? following?.id
    : undefined;
  const toPlan = following
    ? chaptersToPlan(rig, { level: following.id, node: node.canonicalId })
    : [];
  const writeNext =
    !deeper &&
    following &&
    node.role === "concept" &&
    !node.retired &&
    rig.curriculum.status === "approved"
      ? {
          id: following.id,
          label: depthLabel(rig.manifest.levels, index + 1),
          ...(toPlan.length > 0 ? { plan: toPlan } : {}),
        }
      : undefined;
  return {
    ...(next ? { next } : {}),
    ...(deeper ? { deeper } : {}),
    ...(writeNext ? { writeNext } : {}),
    end: !next,
  };
}
