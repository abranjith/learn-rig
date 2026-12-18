import type { GradeResult } from "@learn-rig/contract";

export type RoundStatus = "pending" | "grading" | "graded" | "failed";
export type AttemptState = "grading" | "failed" | "final" | "awaiting_followup";
export type ScenarioStatus = "grading" | "passed" | "in_progress" | "not_passed" | "new";

/** What the state rules read from a round. */
export interface RoundSummary {
  readonly roundNo: number;
  readonly status: RoundStatus;
  readonly isPassed: boolean | null;
  readonly score?: number | null;
  readonly maxScore?: number | null;
}

/**
 * The state of one attempt (FEAT-012 §2). Pure.
 * - `grading`: a round is `pending` or `grading`;
 * - `failed`: the last round failed;
 * - `final`: round 2 is graded, or the learner finished after round 1;
 * - `awaiting_followup`: round 1 is graded and nothing else happened.
 */
export function attemptState(
  rounds: readonly RoundSummary[],
  finishedAt: Date | number | null,
): AttemptState {
  if (rounds.some((r) => r.status === "pending" || r.status === "grading")) return "grading";
  const ordered = [...rounds].sort((a, b) => a.roundNo - b.roundNo);
  const last = ordered.at(-1);
  if (last?.status === "failed") return "failed";
  if (ordered.some((r) => r.roundNo === 2 && r.status === "graded") || finishedAt !== null) {
    return "final";
  }
  return "awaiting_followup";
}

/** The attempt's score: the last graded round's. */
export function attemptScore(
  rounds: readonly RoundSummary[],
): { score: number; maxScore: number; passed: boolean } | undefined {
  const graded = rounds
    .filter((r) => r.status === "graded" && r.score != null && r.maxScore != null)
    .sort((a, b) => a.roundNo - b.roundNo)
    .at(-1);
  if (graded?.score == null || graded.maxScore == null) return undefined;
  return { score: graded.score, maxScore: graded.maxScore, passed: graded.isPassed === true };
}

/**
 * The status of a scenario from its attempts: `grading` › `passed` (any graded round passed) ›
 * `in_progress` (an attempt awaiting a follow-up or failed) › `not_passed` › `new`. Pure.
 */
export function scenarioStatus(
  attempts: readonly {
    readonly rounds: readonly RoundSummary[];
    readonly finishedAt: Date | number | null;
  }[],
): ScenarioStatus {
  if (attempts.length === 0) return "new";
  const states = attempts.map((a) => attemptState(a.rounds, a.finishedAt));
  if (states.includes("grading")) return "grading";
  if (attempts.some((a) => a.rounds.some((r) => r.status === "graded" && r.isPassed === true))) {
    return "passed";
  }
  if (states.includes("awaiting_followup") || states.includes("failed")) return "in_progress";
  return "not_passed";
}

/** The reference and missed rubric texts are shown once any attempt is final (D7). */
export function revealFor(
  attempts: readonly {
    readonly rounds: readonly RoundSummary[];
    readonly finishedAt: Date | number | null;
  }[],
): boolean {
  return attempts.some((a) => attemptState(a.rounds, a.finishedAt) === "final");
}

/** A grade as the learner sees it: a missed property's text is `null` until revealed. */
export type FilteredGrade = Omit<GradeResult, "dimensions"> & {
  dimensions: (Omit<GradeResult["dimensions"][number], "properties"> & {
    properties: (Omit<GradeResult["dimensions"][number]["properties"][number], "text"> & {
      text: string | null;
    })[];
  })[];
};

/**
 * Hides the wording of missed properties until the scenario is revealed, so a retry cannot copy
 * the rubric. Met properties, scores, gaps, the summary and follow-up questions are kept. Pure.
 */
export function filterGrade(result: GradeResult, revealed: boolean): FilteredGrade {
  return {
    ...result,
    dimensions: result.dimensions.map((dimension) => ({
      ...dimension,
      properties: dimension.properties.map((property) => ({
        ...property,
        text: revealed || property.met ? property.text : null,
      })),
    })),
  };
}
