import type { LearnerDatabase } from "../db/open.js";
import type { Aliases } from "../progress/aliases.js";

export interface LayerAnswer {
  choice: string[];
  correct: boolean;
  eventId: number;
}

export interface LayerPracticeState {
  /** Id of the latest `layer_questions_reset`, or 0. */
  resetEventId: number;
  resetCount: number;
  /** Canonical item id → its latest answer since the reset. */
  answers: Map<string, LayerAnswer>;
}

/** What the learner did with one layer's questions since its latest reset. */
export function layerPracticeState(
  { sqlite }: LearnerDatabase,
  aliases: Aliases,
  { rigUuid, nodeId, level }: { rigUuid: string; nodeId: string; level: number },
): LayerPracticeState {
  const rows = sqlite
    .prepare<
      [string, number],
      { id: number; type: string; nodeId: string; itemId: string | null; data: string }
    >(`
    SELECT id, type, node_id AS nodeId, item_id AS itemId, data FROM progress_event
    WHERE rig_uuid = ? AND level = ? AND run_id IS NULL AND type IN ('question_answered', 'layer_questions_reset')
    ORDER BY id
  `)
    .all(rigUuid, level)
    .filter((row) => aliases.node(rigUuid, row.nodeId) === nodeId);
  const state: LayerPracticeState = { resetEventId: 0, resetCount: 0, answers: new Map() };
  for (const row of rows) {
    if (row.type === "layer_questions_reset") {
      state.resetEventId = row.id;
      state.resetCount++;
      state.answers.clear();
      continue;
    }
    if (!row.itemId) continue;
    try {
      const data = JSON.parse(row.data) as { choice?: unknown; correct?: unknown };
      state.answers.set(aliases.item(rigUuid, row.itemId), {
        choice: Array.isArray(data.choice) ? data.choice.map(String) : [],
        correct: data.correct === true,
        eventId: row.id,
      });
    } catch {
      // A malformed row is skipped, like everywhere the ledger is read.
    }
  }
  return state;
}
