import type { ReplayScore } from "@learn-rig/contract";
import type { LedgerEvent } from "../ledger/events.js";
import type { Aliases } from "../progress/aliases.js";
export interface Attempt {
  runId: string;
  score: ReplayScore;
  answers: Map<string, boolean>;
}

/** Complete in ledger order, even when two open sessions are interleaved. */
export function replayAttempts(
  events: readonly LedgerEvent[],
  aliases: Aliases,
  layer: { rigUuid: string; nodeId: string; level: number },
) {
  const groups = new Map<string, Attempt>();
  const complete: Attempt[] = [];
  for (const e of events) {
    if (
      e.type !== "question_answered" ||
      e.data.context !== "replay" ||
      !e.runId ||
      !e.itemId ||
      !e.nodeId ||
      e.rigUuid !== layer.rigUuid ||
      e.level !== layer.level ||
      aliases.node(e.rigUuid, e.nodeId) !== layer.nodeId
    )
      continue;
    const attempt = groups.get(e.runId) ?? {
      runId: e.runId,
      score: { total: e.data.of, correct: 0, at: 0 },
      answers: new Map<string, boolean>(),
    };
    const item = aliases.item(e.rigUuid, e.itemId);
    if (
      attempt.score.total !== e.data.of ||
      attempt.answers.has(item) ||
      attempt.answers.size + 1 !== e.data.position
    )
      continue;
    groups.set(e.runId, attempt);
    attempt.answers.set(item, e.data.correct);
    if (e.data.correct) attempt.score.correct++;
    attempt.score.at = e.occurredAt;
    if (attempt.answers.size === e.data.of) complete.push(attempt);
  }
  return complete;
}
export function compareAttempt(score: ReplayScore, best: ReplayScore | null) {
  if (!best) return "first";
  const delta = score.correct * best.total - best.correct * score.total;
  return delta > 0 ? "new_best" : delta === 0 ? "matched" : "below";
}
export function personalBest(attempts: readonly Attempt[]) {
  let best: ReplayScore | null = null;
  for (const { score } of attempts)
    if (!best || compareAttempt(score, best) === "new_best") best = score;
  return best;
}
export function lastTimeFor(attempt: Attempt | undefined, itemId: string) {
  const correct = attempt?.answers.get(itemId);
  return correct === undefined ? null : correct ? "correct" : "incorrect";
}
