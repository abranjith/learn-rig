import type { Clock, LearnerDatabase } from "../db/open.js";
import { comboFor, runCombos } from "../game/combo.js";
import { appendProgressEvent, ratingDataSchema } from "../ledger/append.js";
import type { Aliases } from "../progress/aliases.js";
import { PROGRESS_RULES, RECALLED_RATING } from "../progress/rules.js";
import { ratingXp } from "../progress/xp.js";
import { applyRating, newCardFields, type ReviewRating } from "./fsrs.js";
import { findReviewState, saveReviewState } from "./state.js";

/** Review runs have no table: a run is its `review_run_started` event and the events after it. */
export function startRun(
  database: LearnerDatabase,
  { runId, itemCount }: { runId: string; itemCount: number },
  clock: Clock,
): void {
  appendProgressEvent(
    database,
    { type: "review_run_started", runId, data: { item_count: itemCount } },
    clock,
  );
}

export type RunStatus =
  | "not_found"
  | {
      startId: number;
      startedAt: number;
      finished: boolean;
      /** `rigUuid\0canonicalItemId` of each card rated in the run. */
      rated: Set<string>;
      ratings: { rigUuid: string; rating: number; combo: number }[];
    };

export function runStatus({ sqlite }: LearnerDatabase, aliases: Aliases, runId: string): RunStatus {
  const rows = sqlite
    .prepare<
      [string],
      {
        id: number;
        at: number;
        type: string;
        rigUuid: string | null;
        itemId: string | null;
        data: string;
      }
    >(
      `SELECT id,occurred_at AS at,type, rig_uuid AS rigUuid, item_id AS itemId, data FROM progress_event
       WHERE run_id = ? ORDER BY id`,
    )
    .all(runId);
  const start = rows.find((r) => r.type === "review_run_started");
  if (!start) return "not_found";
  const status = {
    startId: start.id,
    startedAt: start.at,
    finished: false,
    rated: new Set<string>(),
    ratings: [] as { rigUuid: string; rating: number; combo: number }[],
  };
  for (const row of rows) {
    if (row.type === "review_run_finished") status.finished = true;
    if (row.type !== "review_rated" || !row.rigUuid || !row.itemId) continue;
    try {
      const data = ratingDataSchema.parse(JSON.parse(row.data));
      status.rated.add(`${row.rigUuid}\0${aliases.item(row.rigUuid, row.itemId)}`);
      status.ratings.push({ ...data, rigUuid: row.rigUuid });
    } catch {
      // Skipped like any malformed ledger row.
    }
  }
  return status;
}

export interface RateInput {
  runId: string;
  rigUuid: string;
  /** Canonical ids. */
  nodeId: string;
  itemId: string;
  level: number | null;
  kind: string;
  rating: ReviewRating;
}

/**
 * Rates one card of a run in one transaction: the `review_rated` event, then the FSRS state
 * (created for a flashcard's first rating). Only XP uses the combo.
 */
export function rateItem(
  database: LearnerDatabase,
  aliases: Aliases,
  input: RateInput,
  clock: Clock,
):
  | "not_found"
  | "run_finished"
  | "already_rated"
  | { combo: number; hits: number; dueAt: number; xpAwarded: number } {
  return database.sqlite
    .transaction(() => {
      const status = runStatus(database, aliases, input.runId);
      if (status === "not_found") return "not_found" as const;
      if (status.finished) return "run_finished" as const;
      if (status.rated.has(`${input.rigUuid}\0${input.itemId}`)) return "already_rated" as const;
      const at = clock();
      const { combo, hits } = comboFor(
        status.ratings.map((r) => r.rating),
        input.rating,
      );
      const eventId = appendProgressEvent(
        database,
        {
          type: "review_rated",
          rigUuid: input.rigUuid,
          nodeId: input.nodeId,
          level: input.level,
          itemId: input.itemId,
          runId: input.runId,
          data: { rating: input.rating, combo },
        },
        () => at,
      );
      const existing = findReviewState(database, aliases, input.rigUuid, input.itemId);
      const fields = applyRating(existing ?? newCardFields(at), input.rating, at);
      saveReviewState(
        database,
        existing
          ? { ...existing, ...fields, sourceEventId: eventId }
          : {
              rigUuid: input.rigUuid,
              itemId: input.itemId,
              nodeId: input.nodeId,
              level: input.level,
              itemKind: input.kind,
              sourceEventId: eventId,
              ...fields,
            },
        at,
        existing !== undefined,
      );
      return { combo, hits, dueAt: fields.dueAt, xpAwarded: ratingXp(input.rating, combo) };
    })
    .immediate();
}

/** Finishes a run. A run with at least one rating earns the run XP. */
export function finishRun(
  database: LearnerDatabase,
  aliases: Aliases,
  runId: string,
  clock: Clock,
  runFinishedXp: number = PROGRESS_RULES.runFinishedXp,
) {
  return database.sqlite
    .transaction(() => {
      const status = runStatus(database, aliases, runId);
      if (status === "not_found") return "not_found" as const;
      if (status.finished) return "run_finished" as const;
      const at = clock();
      appendProgressEvent(database, { type: "review_run_finished", runId }, () => at);
      const { bestCombo, longestHits } = runCombos(status.ratings.map((r) => r.rating));
      const rigs = new Map<string, { rigUuid: string; rated: number; recalled: number }>();
      let comboBonusXp = 0;
      for (const { rigUuid, rating, combo } of status.ratings) {
        const counts = rigs.get(rigUuid) ?? { rigUuid, rated: 0, recalled: 0 };
        counts.rated++;
        if (rating >= RECALLED_RATING) counts.recalled++;
        rigs.set(rigUuid, counts);
        comboBonusXp += ratingXp(rating, combo) - ratingXp(rating, 1);
      }

      const rated = status.ratings.length;
      const xp = status.ratings.reduce(
        (sum, { rating, combo }) => sum + ratingXp(rating, combo),
        0,
      );
      return {
        rated,
        bestCombo,
        longestHits,
        comboBonusXp,
        durationMs: Math.max(0, at - status.startedAt),
        byRig: [...rigs.values()],
        recalled: status.ratings.filter(({ rating }) => rating >= RECALLED_RATING).length,
        xpAwarded: xp + (rated > 0 ? runFinishedXp : 0),
      };
    })
    .immediate();
}
