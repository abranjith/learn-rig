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
  REPLAY_SIZE_MAX,
  type ReplayAnswerResult,
  type ReplayStart,
  replayAnswerRequestSchema,
  replayParamsSchema,
} from "@learn-rig/contract";
import {
  type Clock,
  compareAttempt,
  drawQuestions,
  flaggedItemIds,
  type LearnerDatabase,
  lastTimeFor,
  layerPracticeState,
  loadAliases,
  PROGRESS_RULES,
  personalBest,
  readProgressEvents,
  recordAnswer,
  recordLayerRead,
  replayAttempts,
  resetLayerQuestions,
} from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody, validate } from "../errors.js";
import type { JobRunner } from "../jobs/runner.js";
import type { ServerLogger } from "../logger.js";
import { layerPool, resolveLayer } from "../practice-pool.js";
import { createReplayRegistry } from "../replays.js";
import type { RigCache } from "../rig-cache.js";
import { settled } from "../settle.js";

const BASE = "/api/rigs/:rig/nodes/:node/layers/:level";

export interface PracticeRouteOptions {
  newId: () => string;
  db: LearnerDatabase;
  cache: RigCache;
  clock: Clock;
  logger: ServerLogger;
  jobs?: JobRunner | undefined;
}

/** Layer reads and follow-up questions (FEAT-010). Choices are never logged. */
export function mountPracticeRoutes(
  app: Hono,
  { db, cache, clock, logger, jobs, newId }: PracticeRouteOptions,
): void {
  const registry = createReplayRegistry({ clock, newId });
  type Layer = ReturnType<typeof resolveLayer>;
  function layerKey(target: Layer) {
    return { rigUuid: target.row.uuid, nodeId: target.canonicalId, level: target.index };
  }
  function history(target: Layer) {
    const layer = layerKey(target);
    return replayAttempts(
      readProgressEvents(db, { rigUuid: layer.rigUuid }).events,
      loadAliases(db, layer.rigUuid),
      layer,
    );
  }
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
      settled(db, clock, logger, (fixed) =>
        recordLayerRead(
          db,
          {
            rigUuid: target.row.uuid,
            nodeId: target.canonicalId,
            level: target.index,
            contentHash,
          },
          fixed,
        ),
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
    return c.json<QuestionDraw>({
      items,
      poolSize,
      unansweredCount,
      answeredCount,
      flaggedCount,
      personalBest: personalBest(history(target)),
      replayable: poolSize - flaggedCount >= PROGRESS_RULES.replayMinItems,
    });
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
    return c.json<AnswerResult>(answer(target, item, choice).result);
  });

  function answer(
    target: Layer,
    item: ReturnType<typeof layerPool>[number],
    choice: string[],
    replay?: { runId: string; of: number },
  ) {
    const rigUuid = target.row.uuid;
    const aliases = loadAliases(db, rigUuid);
    const canonical = item.itemId;
    const options = new Set(item.payload.options.map(({ id }) => id));
    if (!choice.every((id) => options.has(id)))
      throw new ApiError(422, "invalid_request", "Unknown option", [
        { path: "choice", message: "Every choice must be one of the question's options" },
      ]);
    if (flaggedItemIds(db, aliases, rigUuid).has(canonical))
      throw new ApiError(409, "question_flagged", "This question has an open report");
    const { correct } = gradeChoice(item.payload, choice);
    const outcome = settled(db, clock, logger, (fixed) =>
      recordAnswer(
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
          ...(replay ? { replay } : {}),
        },
        fixed,
      ),
    );
    if (outcome === "already_answered")
      throw new ApiError(
        409,
        "already_answered",
        replay
          ? "Already answered in this replay"
          : "This question was already answered; reset the layer's questions to practise",
      );
    return {
      position: outcome.position,
      result: {
        itemId: canonical,
        correct,
        correctIds: item.payload.answer,
        explanation: item.payload.explanation,
        xpAwarded: outcome.xpAwarded,
        practice: outcome.practice,
        reviewItem: outcome.reviewItem,
      },
    };
  }

  app.post(`${BASE}/replays`, (c) => {
    const target = layerOf(c.req.param());
    const layer = layerKey(target);
    const flagged = flaggedItemIds(db, loadAliases(db, layer.rigUuid), layer.rigUuid);
    const pool = layerPool(db, target, logger).filter((item) => !flagged.has(item.itemId));
    if (pool.length < PROGRESS_RULES.replayMinItems)
      throw new ApiError(409, "nothing_to_replay", "Too few questions");
    if (pool.length > REPLAY_SIZE_MAX)
      throw new ApiError(
        422,
        "invalid_request",
        `A replay supports up to ${REPLAY_SIZE_MAX} questions`,
      );
    const replayId = registry.open({ ...layer, itemIds: pool.map((item) => item.itemId) });
    const attempts = history(target);
    const previous = attempts.at(-1);
    const draw = drawQuestions({
      pool,
      seed: replayId,
      count: pool.length,
      answered: new Map(),
      flagged,
    });
    const items: ReplayStart["items"] = draw.items.map(({ item }) => ({
      itemId: item.itemId,
      bridgeId: item.bridgeId,
      contentHash: item.contentHash,
      prompt: item.payload.prompt,
      options: item.payload.options,
      multiple: item.payload.answer.length > 1,
      lastTime: lastTimeFor(previous, item.itemId),
    }));
    return c.json<ReplayStart>(
      { replayId, items, previous: previous?.score ?? null, best: personalBest(attempts) },
      201,
    );
  });

  app.post("/api/replays/:id/answers", async (c) => {
    const { id } = validate(replayParamsSchema, c.req.param());
    const { itemId, choice } = await jsonBody(c, replayAnswerRequestSchema);
    const replay = registry.get(id);
    if (!replay) throw new ApiError(404, "replay_not_found", "Replay expired");
    if (!replay.itemIds.includes(itemId))
      throw new ApiError(422, "invalid_request", "Unknown question", [
        { path: "itemId", message: "Question outside replay" },
      ]);
    if (!cache.get(replay.rigUuid))
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    let target: Layer;
    try {
      target = resolveLayer(cache, db, replay.rigUuid, replay.nodeId, levelId(replay.level));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        throw new ApiError(409, "stale_content", "Layer changed");
      throw error;
    }
    const canonical = loadAliases(db, replay.rigUuid).item(replay.rigUuid, itemId);
    const item = layerPool(db, target, logger).find((i) => i.itemId === canonical);
    if (!item) throw new ApiError(409, "stale_content", "Question changed");
    const total = replay.itemIds.length;
    const {
      position,
      result: { reviewItem: _reviewItem, ...graded },
    } = answer(target, item, choice, { runId: id, of: total });
    if (!position) throw new Error("Missing replay position");
    const complete = position === total;
    const attempts = complete ? history(target) : [];
    const score = attempts.find((a) => a.runId === id)?.score ?? null;
    if (complete) registry.close(id);
    return c.json<ReplayAnswerResult>({
      ...graded,
      position,
      total,
      complete,
      score,
      result: score
        ? compareAttempt(score, personalBest(attempts.filter((a) => a.runId !== id)))
        : null,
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
