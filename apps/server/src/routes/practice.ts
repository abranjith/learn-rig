import {
  type AnswerResult,
  answerRequestSchema,
  type DrawnQuestion,
  generateQuestionsRequestSchema,
  gradeChoice,
  layerParamsSchema,
  layerReadRequestSchema,
  levelId,
  type QuestionDraw,
} from "@learn-rig/contract";
import {
  type Clock,
  drawQuestions,
  flaggedItemIds,
  type LearnerDatabase,
  layerPracticeState,
  loadAliases,
  PROGRESS_RULES,
  recordAnswer,
  recordLayerRead,
  resetLayerQuestions,
} from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody, validate } from "../errors.js";
import type { JobRunner } from "../jobs/runner.js";
import type { ServerLogger } from "../logger.js";
import { layerPool, resolveLayer } from "../practice-pool.js";
import type { RigCache } from "../rig-cache.js";

const BASE = "/api/rigs/:rig/nodes/:node/layers/:level";

export interface PracticeRouteOptions {
  db: LearnerDatabase;
  cache: RigCache;
  clock: Clock;
  logger: ServerLogger;
  jobs?: JobRunner | undefined;
}

/** Layer reads and follow-up questions (FEAT-010). Choices are never logged. */
export function mountPracticeRoutes(
  app: Hono,
  { db, cache, clock, logger, jobs }: PracticeRouteOptions,
): void {
  const layerOf = (params: Record<string, string>) => {
    const { rig, node, level } = validate(layerParamsSchema, params);
    return resolveLayer(cache, db, rig, node, level);
  };

  app.post(`${BASE}/read`, async (c) => {
    const target = layerOf(c.req.param());
    const { contentHash } = await jsonBody(c, layerReadRequestSchema);
    if (contentHash !== target.layer.contentHash)
      throw new ApiError(
        409,
        "stale_content",
        "This content changed; reload to see the new version",
      );
    return c.json(
      recordLayerRead(
        db,
        {
          rigUuid: target.row.uuid,
          nodeId: target.canonicalId,
          level: target.index,
          contentHash,
        },
        clock,
      ),
    );
  });

  app.get(`${BASE}/questions`, (c) => {
    const target = layerOf(c.req.param());
    const rigUuid = target.row.uuid;
    const aliases = loadAliases(db, rigUuid);
    const state = layerPracticeState(db, aliases, {
      rigUuid,
      nodeId: target.canonicalId,
      level: target.index,
    });
    const result = drawQuestions({
      pool: layerPool(db, target, logger),
      answered: new Map([...state.answers].map(([id, { eventId }]) => [id, eventId])),
      flagged: flaggedItemIds(db, aliases, rigUuid),
      count: PROGRESS_RULES.drawCount,
      seed: `${rigUuid}:${target.canonicalId}:${target.index}:${state.resetCount}`,
    });
    const items: DrawnQuestion[] = result.items.map(({ item, status }) => {
      const last = state.answers.get(item.itemId);
      return {
        itemId: item.itemId,
        bridgeId: item.bridgeId,
        contentHash: item.contentHash,
        prompt: item.payload.prompt,
        options: item.payload.options,
        multiple: item.payload.answer.length > 1,
        status,
        last:
          status === "unanswered" || !last
            ? null
            : {
                choice: last.choice,
                correct: last.correct,
                correctIds: item.payload.answer,
                explanation: item.payload.explanation,
              },
      };
    });
    const { poolSize, unansweredCount, answeredCount, flaggedCount } = result;
    return c.json<QuestionDraw>({ items, poolSize, unansweredCount, answeredCount, flaggedCount });
  });

  app.post(`${BASE}/questions/answers`, async (c) => {
    const target = layerOf(c.req.param());
    const { itemId, choice } = await jsonBody(c, answerRequestSchema);
    const rigUuid = target.row.uuid;
    const aliases = loadAliases(db, rigUuid);
    const canonical = aliases.item(rigUuid, itemId);
    const item = layerPool(db, target, logger, { allBridges: true }).find(
      (candidate) => candidate.itemId === canonical,
    );
    if (!item)
      throw new ApiError(422, "invalid_request", "Unknown question", [
        { path: "itemId", message: "Not a follow-up question of this layer" },
      ]);
    const options = new Set(item.payload.options.map(({ id }) => id));
    if (!choice.every((id) => options.has(id)))
      throw new ApiError(422, "invalid_request", "Unknown option", [
        { path: "choice", message: "Every choice must be one of the question's options" },
      ]);
    if (flaggedItemIds(db, aliases, rigUuid).has(canonical))
      throw new ApiError(409, "question_flagged", "This question has an open report");
    const { correct } = gradeChoice(item.payload, choice);
    const outcome = recordAnswer(
      db,
      aliases,
      {
        rigUuid,
        nodeId: target.canonicalId,
        itemId: canonical,
        level: target.index,
        bridgeId: item.bridgeId,
        contentHash: item.contentHash,
        kind: item.kind,
        choice,
        correct,
      },
      clock,
    );
    if (outcome === "already_answered")
      throw new ApiError(
        409,
        "already_answered",
        "This question was already answered; reset the layer's questions to practise",
      );
    return c.json<AnswerResult>({
      itemId: canonical,
      correct,
      correctIds: item.payload.answer,
      explanation: item.payload.explanation,
      xpAwarded: outcome.xpAwarded,
      practice: outcome.practice,
      reviewItem: outcome.reviewItem,
    });
  });

  app.post(`${BASE}/questions/reset`, (c) => {
    const target = layerOf(c.req.param());
    return c.json(
      resetLayerQuestions(
        db,
        loadAliases(db, target.row.uuid),
        { rigUuid: target.row.uuid, nodeId: target.canonicalId, level: target.index },
        clock,
      ),
    );
  });

  if (jobs) {
    const runner = jobs;
    app.post(`${BASE}/questions/generate`, async (c) => {
      const target = layerOf(c.req.param());
      const { count } = await jsonBody(c, generateQuestionsRequestSchema);
      const job = runner.start({
        op: "quiz",
        rig: target.row.uuid,
        args: { node: target.canonicalId, level: levelId(target.index), count },
      });
      return c.json(job, 202);
    });
  }
}
