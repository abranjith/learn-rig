import type { Profile, RigDetail, RigMastery, RigSummary, Today } from "@learn-rig/contract";
import { HIGHLIGHT_TONES, type HighlightTone } from "@learn-rig/ui";
import { homeCopy } from "../../copy/home.js";
import * as paths from "../../routes/paths.js";

/** The greeting for a local hour (0–23). */
export function greeting(hour: number) {
  if (hour >= 5 && hour <= 11) return homeCopy.morning;
  if (hour >= 12 && hour <= 17) return homeCopy.afternoon;
  return homeCopy.evening;
}

/** True while no topic in any course is past New. */
export function isFirstRun(profile: Pick<Profile, "rigs">) {
  return profile.rigs.every(
    ({ mastery }) => mastery.studied + mastery.checked + mastery.retained + mastery.applied === 0,
  );
}

export type Segment = "done" | "next" | "todo";

export interface ContinueModel {
  readonly courseUuid: string;
  readonly courseTitle: string;
  readonly chapterTitle: string;
  readonly topicTitle: string;
  readonly topicSummary?: string | undefined;
  /** One per active, non-challenge topic of the chapter, in curriculum order. */
  readonly segments: readonly Segment[];
  readonly done: number;
  readonly total: number;
  readonly target: string;
}

/**
 * The Continue card for today's first suggestion. Undefined when the course is unavailable or
 * the topic is not in an active chapter.
 */
export function continueModel(
  suggestion: Today["suggestions"][number],
  detail: RigDetail,
  mastery: Pick<RigMastery, "nodes">,
): ContinueModel | undefined {
  if (detail.availability !== "available") return undefined;
  for (const track of detail.curriculum.tracks) {
    if (track.retired) continue;
    const node = track.nodes.find((n) => n.id === suggestion.nodeId && !n.retired);
    if (!node) continue;
    const segments = track.nodes
      .filter((n) => !n.retired && n.role !== "boss")
      .map((n): Segment => {
        if (n.id === node.id) return "next";
        const state = mastery.nodes[n.id];
        return state && state !== "unseen" ? "done" : "todo";
      });
    return {
      courseUuid: detail.uuid,
      courseTitle: detail.title,
      chapterTitle: track.title,
      topicTitle: node.title,
      topicSummary: node.summary,
      segments,
      done: segments.filter((s) => s === "done").length,
      total: segments.length,
      target: paths.lesson(suggestion.rigUuid, suggestion.nodeId, suggestion.level),
    };
  }
  return undefined;
}

/** Topics read in one course: every topic past New. */
export function courseProgress(rig: Pick<Profile["rigs"][number], "nodes" | "mastery">) {
  const total = Math.max(0, rig.nodes);
  return { read: Math.min(total, Math.max(0, total - rig.mastery.unseen)), total };
}

export type CourseTint =
  | { readonly kind: "accent"; readonly accent: string }
  | { readonly kind: "tone"; readonly tone: HighlightTone };

/**
 * A course card's tint: its own accent when the theme accepts it (`accepts`, the AccentScope
 * check), otherwise the highlighter at its place in the title-sorted list.
 */
export function courseTint(
  rig: Pick<RigSummary, "accent">,
  index: number,
  accepts: (accent: string) => boolean,
): CourseTint {
  if (rig.accent && accepts(rig.accent)) return { kind: "accent", accent: rig.accent };
  const tone = HIGHLIGHT_TONES[((index % 5) + 5) % 5] ?? "yellow";
  return { kind: "tone", tone };
}
