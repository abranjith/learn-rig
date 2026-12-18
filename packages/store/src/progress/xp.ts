import type { LedgerEvent } from "../ledger/events.js";
import type { Aliases } from "./aliases.js";
import { PROGRESS_RULES, type ProgressRules, RECALLED_RATING } from "./rules.js";

const itemKey = (aliases: Aliases, rig: string, item: string) =>
  `${rig}\0${aliases.item(rig, item)}`;

/**
 * Ids of the `question_answered` events that earn follow-up XP: the earliest correct answer to
 * each question, after resolving renamed item ids.
 */
export function firstCorrectAnswers(events: readonly LedgerEvent[], aliases: Aliases): Set<number> {
  const seen = new Set<string>();
  const result = new Set<number>();
  for (const event of events) {
    if (event.type !== "question_answered" || !event.data.correct) continue;
    if (!event.rigUuid || !event.itemId) continue;
    const key = itemKey(aliases, event.rigUuid, event.itemId);
    if (seen.has(key)) continue;
    seen.add(key);
    result.add(event.id);
  }
  return result;
}

/**
 * Ids of the `scenario_graded` events that earn boss XP: the earliest passing grade of each
 * scenario, after resolving renamed item ids (FEAT-012).
 */
export function firstPassingGrades(events: readonly LedgerEvent[], aliases: Aliases): Set<number> {
  const seen = new Set<string>();
  const result = new Set<number>();
  for (const event of events) {
    if (event.type !== "scenario_graded" || !event.data.passed) continue;
    if (!event.rigUuid || !event.itemId) continue;
    const key = itemKey(aliases, event.rigUuid, event.itemId);
    if (seen.has(key)) continue;
    seen.add(key);
    result.add(event.id);
  }
  return result;
}

/** XP a review rating earns: recalled (Hard or better) × combo. */
export function ratingXp(
  rating: number,
  combo: number,
  rules: Pick<ProgressRules, "reviewRecallXp" | "maxCombo"> = PROGRESS_RULES,
): number {
  if (rating < RECALLED_RATING) return 0;
  return rules.reviewRecallXp * Math.min(Math.max(combo, 1), rules.maxCombo);
}

/** Pure: the learner's XP total from the ledger (events in id order). */
export function deriveXp(
  events: readonly LedgerEvent[],
  aliases: Aliases,
  rules: ProgressRules = PROGRESS_RULES,
): number {
  let xp =
    firstCorrectAnswers(events, aliases).size * rules.followUpXp +
    firstPassingGrades(events, aliases).size * rules.bossPassXp;
  const ratedRuns = new Set<string>();
  const quests = new Set<string>();
  const finished = new Set<string>();
  for (const event of events) {
    if (event.type === "quest_completed")
      quests.add(`${event.data.quest_day}:${event.data.quest_key}`);
    if (event.type === "review_rated") {
      xp += ratingXp(event.data.rating, event.data.combo, rules);
      if (event.runId) ratedRuns.add(event.runId);
    } else if (event.type === "review_run_finished" && event.runId) {
      if (ratedRuns.has(event.runId) && !finished.has(event.runId)) xp += rules.runFinishedXp;
      finished.add(event.runId);
    }
  }
  return xp + quests.size * rules.questXp;
}
