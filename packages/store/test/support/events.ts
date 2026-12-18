import type { LedgerEvent } from "../../src/index.js";

export const RIG = "00000000-0000-4000-8000-000000000001";
export const OTHER_RIG = "00000000-0000-4000-8000-000000000002";
export const RUN = "01JZ0000000000000000000001";
export const RUN_2 = "01JZ0000000000000000000002";

let next = 0;
const base = {
  occurredAt: 1,
  localDay: "2026-12-16",
  rigUuid: RIG,
  nodeId: null,
  level: null,
  itemId: null,
  bridgeId: null,
  blockId: null,
  contentHash: null,
  runId: null,
  refEventId: null,
};

/** Synthetic ledger rows for pure derivation tests; ids increase in call order. */
export const ev = {
  reset() {
    next = 0;
  },
  read(nodeId: string, level = 0, localDay = base.localDay, rigUuid = RIG): LedgerEvent {
    return { ...base, id: ++next, type: "layer_read", rigUuid, nodeId, level, localDay, data: {} };
  },
  answer(
    nodeId: string,
    itemId: string,
    correct: boolean,
    { level = 0, localDay = base.localDay, rigUuid = RIG } = {},
  ): LedgerEvent {
    return {
      ...base,
      id: ++next,
      type: "question_answered",
      rigUuid,
      nodeId,
      level,
      itemId,
      localDay,
      data: { correct, choice: ["a"], context: "follow_up" },
    };
  },
  resetLayer(nodeId: string, level = 0): LedgerEvent {
    return { ...base, id: ++next, type: "layer_questions_reset", nodeId, level, data: {} };
  },
  rated(
    itemId: string,
    rating: number,
    runId = RUN,
    combo = 1,
    localDay = base.localDay,
  ): LedgerEvent {
    return {
      ...base,
      id: ++next,
      type: "review_rated",
      nodeId: "node",
      itemId,
      runId,
      localDay,
      data: { rating, combo },
    };
  },
  graded(
    nodeId: string,
    itemId: string,
    passed: boolean,
    { rigUuid = RIG, roundNo = 1 as 1 | 2, submissionId = 1 } = {},
  ): LedgerEvent {
    return {
      ...base,
      id: ++next,
      type: "scenario_graded",
      rigUuid,
      nodeId,
      itemId,
      data: {
        submission_id: submissionId,
        round_no: roundNo,
        score: passed ? 4 : 1,
        max_score: 6,
        passed,
      },
    };
  },
  finished(runId = RUN, localDay = base.localDay): LedgerEvent {
    return {
      ...base,
      id: ++next,
      type: "review_run_finished",
      rigUuid: null,
      runId,
      localDay,
      data: {},
    };
  },
};
