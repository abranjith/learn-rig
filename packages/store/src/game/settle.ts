import { questKindSchema } from "@learn-rig/contract";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { appendProgressEvent, learningDay } from "../ledger/append.js";
import { type LedgerEvent, readProgressEvents } from "../ledger/events.js";
import { type Aliases, loadAliases } from "../progress/aliases.js";
import { PROGRESS_RULES } from "../progress/rules.js";
import { deriveStreak } from "../progress/streak.js";
import { reviewStates } from "../review/state.js";
import { readSettings } from "../settings/repo.js";
import { dueAtDayStart, todayQuests } from "./quests.js";

/** Called under the writer lock, so checking and recording coverage are atomic. */
export function settleGame(database: LearnerDatabase, aliases: Aliases, at: number) {
  const { events } = readProgressEvents(database);
  const day = learningDay(database, at);
  const { pending } = deriveStreak(events, day, aliases);
  for (const covered_day of pending)
    appendProgressEvent(database, { type: "streak_freeze_used", data: { covered_day } }, () => at);
  const questsCompleted: string[] = [];
  for (const q of questsForDay(database, day, events, aliases)) {
    if (
      q.progress < q.target ||
      events.some(
        (e) =>
          e.type === "quest_completed" && e.data.quest_key === q.key && e.data.quest_day === day,
      )
    )
      continue;
    appendProgressEvent(
      database,
      { type: "quest_completed", data: { quest_day: day, quest_key: q.key } },
      () => at,
    );
    questsCompleted.push(q.key);
  }
  return { freezesUsed: pending, questsCompleted };
}

/** A failed game rule rolls back to its savepoint, preserving the learning action. */
export function withGameSettlement<T>(
  database: LearnerDatabase,
  clock: Clock,
  write: (fixed: Clock) => T,
  onSettleError: (error: unknown) => void,
) {
  const at = clock();
  return database.sqlite
    .transaction(() => {
      const result = write(() => at);
      try {
        const settled = database.sqlite.transaction(() =>
          settleGame(database, loadAliases(database), at),
        )();
        return { result, settled };
      } catch (error) {
        onSettleError(error);
        return { result, settled: null };
      }
    })
    .immediate();
}

export function questsForDay(
  db: LearnerDatabase,
  day: string,
  events: readonly LedgerEvent[],
  aliases: Aliases,
) {
  return todayQuests(
    day,
    dueAtDayStart(reviewStates(db), day, readSettings(db).dayStartsAtHour),
    events,
    aliases,
  );
}
export function questsCompletedSince(db: LearnerDatabase, eventId: number) {
  return readProgressEvents(db, { after: eventId }).events.flatMap((event) => {
    if (event.type !== "quest_completed") return [];
    const key = event.data.quest_key;
    const [name, n] = key.split(":");
    const kind = questKindSchema.safeParse(name);
    const target = Number(n);
    return kind.success && Number.isSafeInteger(target) && target > 0
      ? [{ key, kind: kind.data, target, xp: PROGRESS_RULES.questXp }]
      : [];
  });
}
