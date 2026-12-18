import type { LedgerEvent } from "../ledger/events.js";
import type { Aliases } from "./aliases.js";
import { PROGRESS_RULES } from "./rules.js";

export interface Streak {
  days: number;
  best: number;
  todayDone: boolean;
  /** The streak reaches yesterday, and today does not count yet. */
  atRisk: boolean;
  freezes: { held: number; max: number };
  covered: string[];
  pending: string[];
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
  const active = streakDays(events, aliases);
  const used = new Set(
    events.flatMap((e) => (e.type === "streak_freeze_used" ? [e.data.covered_day] : [])),
  );
  return walkStreak(active, used, today);
}

/** Only visit days with activity or recorded coverage. UTC ordinals avoid local DST jumps. */
export function walkStreak(
  active: ReadonlySet<string>,
  used: ReadonlySet<string>,
  today: string,
): Streak {
  const { freezeEveryDays, maxFreezes: max } = PROGRESS_RULES;
  let days = 0,
    best = 0,
    held = 0;
  const covered: string[] = [],
    pending: string[] = [];
  const ms = 86400000;
  let last: number | undefined;
  function earn() {
    days++;
    best = Math.max(days, best);
    if (days % freezeEveryDays === 0) held = Math.min(max, held + 1);
  }
  function reset() {
    days = 0;
    covered.length = 0;
  }
  for (const day of [...new Set([...active, ...used])].sort()) {
    if (day >= today) break;
    const at = Date.parse(day);
    if (last !== undefined && at - last > ms) reset();
    if (active.has(day)) earn();
    else {
      held = Math.max(0, held - 1);
      if (days) covered.push(day);
    }
    last = at;
  }
  if (last !== undefined && days) {
    const gap = (Date.parse(today) - last) / ms - 1;
    if (gap > held) reset();
    else
      for (let i = 1; i <= gap; i++) {
        pending.push(new Date(last + i * ms).toISOString().slice(0, 10));
        held--;
      }
  }
  const todayDone = active.has(today);
  if (todayDone) earn();
  return {
    days,
    best,
    todayDone,
    atRisk: !todayDone && days > 0,
    freezes: { held, max },
    covered: [...covered, ...pending].slice(-7).reverse(),
    pending,
  };
}
