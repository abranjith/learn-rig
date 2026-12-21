import type { ReplayScore } from "@learn-rig/contract";
import type { LearnerDatabase } from "../db/open.js";
import { type LedgerEvent, readProgressEvents } from "../ledger/events.js";
import { type Aliases, loadAliases } from "../progress/aliases.js";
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

/** A depth's replay bests, as `recentReplayBests` returns them. */
export interface RecentReplayBest {
  readonly rigUuid: string;
  readonly nodeId: string;
  readonly level: number;
  readonly best: ReplayScore;
  readonly last: ReplayScore;
}

/**
 * Partition once before applying the same completeness and tie rules as the replay page.
 * `keep` drops records before the `limit`, so the newest kept ones fill it.
 */
export function recentReplayBests(
  database: LearnerDatabase,
  limit = 3,
  events = readProgressEvents(database).events,
  aliases = loadAliases(database),
  keep: (best: RecentReplayBest) => boolean = () => true,
): RecentReplayBest[] {
  const layers = new Map<
    string,
    { rigUuid: string; nodeId: string; level: number; events: LedgerEvent[] }
  >();
  for (const event of events) {
    if (
      event.type !== "question_answered" ||
      event.data.context !== "replay" ||
      !event.rigUuid ||
      !event.nodeId ||
      event.level === null
    )
      continue;
    const { rigUuid, level } = event;
    const nodeId = aliases.node(rigUuid, event.nodeId);
    const key = JSON.stringify([rigUuid, nodeId, level]);
    let layer = layers.get(key);
    if (!layer) {
      layer = { rigUuid, nodeId, level, events: [] };
      layers.set(key, layer);
    }
    layer.events.push(event);
  }
  return [...layers.values()]
    .flatMap(({ events, ...layer }) => {
      const attempts = replayAttempts(events, aliases, layer);
      const best = personalBest(attempts),
        last = attempts.at(-1)?.score;
      return best && last ? [{ ...layer, best, last }] : [];
    })
    .sort((a, b) => b.last.at - a.last.at)
    .filter(keep)
    .slice(0, Math.max(0, limit));
}
