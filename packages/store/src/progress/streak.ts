import type { LedgerEvent } from "../ledger/events.js";
import type { Aliases } from "./aliases.js";

export interface Streak {
  days: number;
  best: number;
  todayDone: boolean;
  /** The streak reaches yesterday, and today does not count yet. */
  atRisk: boolean;
}

function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Pure: the learning days that count for the streak. A day counts with a finished review run that
 * has a rating, or with a layer read plus an answer to one of that layer's questions that day.
 */
export function streakDays(events: readonly LedgerEvent[], aliases: Aliases): Set<string> {
  const days = new Set<string>();
  const reads = new Set<string>();
  const answers = new Set<string>();
  const ratedRuns = new Set<string>();
  const layerKey = (event: LedgerEvent) =>
    `${event.rigUuid}\0${aliases.node(event.rigUuid ?? "", event.nodeId ?? "")}\0${event.level}\0${event.localDay}`;
  for (const event of events) {
    if (event.type === "layer_read") reads.add(layerKey(event));
    else if (event.type === "question_answered") answers.add(layerKey(event));
    else if (event.type === "review_rated" && event.runId) ratedRuns.add(event.runId);
    else if (event.type === "review_run_finished" && event.runId && ratedRuns.has(event.runId))
      days.add(event.localDay);
  }
  for (const key of reads) {
    if (answers.has(key)) days.add(key.slice(key.lastIndexOf("\0") + 1));
  }
  return days;
}

/** Pure: consecutive streak days ending today (or yesterday, when today is not done yet). */
export function deriveStreak(
  events: readonly LedgerEvent[],
  today: string,
  aliases: Aliases,
): Streak {
  const days = streakDays(events, aliases);
  const todayDone = days.has(today);
  let cursor = todayDone ? today : previousDay(today);
  let current = 0;
  while (days.has(cursor)) {
    current++;
    cursor = previousDay(cursor);
  }
  let best = 0;
  for (const day of days) {
    if (days.has(previousDay(day))) continue;
    let length = 0;
    let next = day;
    while (days.has(next)) {
      length++;
      const date = new Date(`${next}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + 1);
      next = date.toISOString().slice(0, 10);
    }
    best = Math.max(best, length);
  }
  return { days: current, best, todayDone, atRisk: !todayDone && current > 0 };
}
