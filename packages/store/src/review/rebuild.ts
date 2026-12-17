import type { LearnerDatabase } from "../db/open.js";
import { readProgressEvents } from "../ledger/events.js";
import { loadAliases } from "../progress/aliases.js";
import { applyRating, type FsrsFields, newCardFields, type ReviewRating } from "./fsrs.js";
import { type ReviewStateRow, reviewStates, saveReviewState } from "./state.js";

/**
 * Rebuilds `review_item_state` from the ledger, in event order, in one transaction: the first
 * answer to a question creates its card, and each rating applies FSRS. The incremental writes
 * (`recordAnswer`, `rateItem`) must produce the same rows.
 */
export function rebuildReviewItemStates(database: LearnerDatabase): number {
  const { sqlite } = database;
  return sqlite
    .transaction(() => {
      const aliases = loadAliases(database);
      const previous = new Map(
        reviewStates(database).map((row) => [
          `${row.rigUuid}\0${aliases.item(row.rigUuid, row.itemId)}`,
          row,
        ]),
      );
      const kindOf = sqlite.prepare<[string, string], { kind: string }>(
        "SELECT kind FROM idx_practice_item WHERE rig_uuid = ? AND item_id = ?",
      );
      const rows = new Map<string, Omit<ReviewStateRow, "updatedAt">>();
      const touched = new Map<string, number>();
      const kind = (rig: string, item: string, fallback: string) =>
        previous.get(`${rig}\0${item}`)?.itemKind ?? kindOf.get(rig, item)?.kind ?? fallback;
      for (const event of readProgressEvents(database).events) {
        if (event.type !== "question_answered" && event.type !== "review_rated") continue;
        if (!event.rigUuid || !event.itemId || !event.nodeId) continue;
        const itemId = aliases.item(event.rigUuid, event.itemId);
        const key = `${event.rigUuid}\0${itemId}`;
        const current = rows.get(key);
        const at = event.occurredAt;
        let fields: FsrsFields | undefined;
        if (event.type === "question_answered") {
          if (current) continue;
          fields = newCardFields(at);
        } else {
          fields = applyRating(current ?? newCardFields(at), event.data.rating as ReviewRating, at);
        }
        rows.set(key, {
          rigUuid: event.rigUuid,
          itemId: current?.itemId ?? previous.get(key)?.itemId ?? itemId,
          nodeId: current?.nodeId ?? event.nodeId,
          level: current ? current.level : event.level,
          itemKind:
            current?.itemKind ??
            kind(
              event.rigUuid,
              itemId,
              event.type === "question_answered" ? "choice" : "flashcard",
            ),
          sourceEventId: event.id,
          createdAt: current?.createdAt ?? at,
          ...fields,
        });
        touched.set(key, at);
      }
      sqlite.prepare("DELETE FROM review_item_state").run();
      for (const [key, row] of rows) {
        const { createdAt, ...rest } = row;
        saveReviewState(database, rest, createdAt, false);
        sqlite
          .prepare("UPDATE review_item_state SET updated_at = ? WHERE rig_uuid = ? AND item_id = ?")
          .run(touched.get(key) ?? createdAt, row.rigUuid, row.itemId);
      }
      return rows.size;
    })
    .immediate();
}
