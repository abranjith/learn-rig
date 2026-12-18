import type { Quest } from "@learn-rig/contract";
import type { LedgerEvent } from "../ledger/events.js";
import { localDay } from "../ledger/local-day.js";
import { prng } from "../lib/prng.js";
import type { Aliases } from "../progress/aliases.js";
import { PROGRESS_RULES, RECALLED_RATING } from "../progress/rules.js";
import type { ReviewStateRow } from "../review/state.js";

function variant(kind: Quest["kind"], target: number, minDue = 0) {
  return { kind, target, key: `${kind}:${target}`, minDue };
}
export const QUEST_VARIANTS = {
  learn: [variant("read", 1), variant("read", 2)],
  practice: [variant("correct", 2), variant("correct", 4), variant("layers", 2)],
  review: [variant("review_run", 1, 1), variant("recall", 5, 5), variant("combo", 3, 7)],
};
export function dailyQuests(day: string, { dueToday }: { dueToday: number }) {
  const random = prng(`quests:${day}`);
  function pick(pool: ReturnType<typeof variant>[]) {
    const q = pool[Math.floor(random() * pool.length)];
    if (!q) throw new Error("Empty quest pool");
    const { key, kind, target } = q;
    return { key, kind, target };
  }
  const learn = pick(QUEST_VARIANTS.learn);
  const practice = pick(QUEST_VARIANTS.practice);
  const review = QUEST_VARIANTS.review.filter((q) => q.minDue <= dueToday);
  return [
    learn,
    practice,
    pick(review.length ? review : QUEST_VARIANTS.practice.filter((q) => q.kind !== practice.kind)),
  ].slice(0, PROGRESS_RULES.questsPerDay);
}

/** Include rescheduled cards, but never cards first introduced today. */
export function dueAtDayStart(
  rows: readonly Pick<ReviewStateRow, "createdAt" | "dueAt" | "lastReviewAt">[],
  day: string,
  hour: number,
) {
  const date = (at: number) => localDay(new Date(at), hour);
  return rows.filter(
    (r) =>
      date(r.createdAt) < day &&
      (date(r.dueAt) <= day || (r.lastReviewAt !== null && date(r.lastReviewAt) === day)),
  ).length;
}

export function questProgress(
  { kind }: Pick<Quest, "kind">,
  events: readonly LedgerEvent[],
  aliases: Aliases,
  day: string,
) {
  const distinct = new Set<string>();
  const rated = new Set<string>();
  let value = 0;
  for (const e of events) {
    if (e.type === "review_rated" && e.runId) rated.add(e.runId);
    if (e.localDay !== day) continue;
    if (kind === "review_run" && e.type === "review_run_finished" && e.runId && rated.has(e.runId))
      distinct.add(e.runId);
    if (e.type === "review_rated") {
      if (kind === "combo") value = Math.max(value, e.data.combo);
      if (kind === "recall" && e.data.rating >= RECALLED_RATING) value++;
    }
    const rig = e.rigUuid;
    if (!rig || !e.nodeId) continue;
    if (
      (kind === "read" && e.type === "layer_read") ||
      (kind === "layers" && e.type === "question_answered")
    )
      distinct.add([rig, aliases.node(rig, e.nodeId), e.level].join(":"));
    if (kind === "correct" && e.type === "question_answered" && e.data.correct && e.itemId)
      distinct.add(`${rig}:${aliases.item(rig, e.itemId)}`);
  }
  return distinct.size + value;
}

export function todayQuests(
  day: string,
  dueToday: number,
  events: readonly LedgerEvent[],
  aliases: Aliases,
): Quest[] {
  return dailyQuests(day, { dueToday }).map((q) => {
    const progress = questProgress(q, events, aliases, day);
    const done =
      progress >= q.target ||
      events.some(
        (e) =>
          e.type === "quest_completed" && e.data.quest_day === day && e.data.quest_key === q.key,
      );
    return { ...q, progress, done, xp: PROGRESS_RULES.questXp };
  });
}
