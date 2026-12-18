import {
  choicePayloadSchema,
  flashcardPayloadSchema,
  gradeChoice,
  levelIndex,
  type PracticeItem,
  type RatingResult,
  type ReviewCard,
  RUN_SIZE_MAX,
  type RunSummary,
  ratingRequestSchema,
  reviewRunParamsSchema,
  reviewRunRequestSchema,
} from "@learn-rig/contract";
import {
  type Clock,
  finishRun,
  flaggedItemIds,
  type LearnerDatabase,
  loadAliases,
  planRun,
  type QueueItem,
  questsCompletedSince,
  type ReviewRating,
  rateItem,
  runStatus,
  startRun,
  todayQueue,
} from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody, validate } from "../errors.js";
import type { ServerLogger } from "../logger.js";
import type { RigCache } from "../rig-cache.js";
import { settled } from "../settle.js";

interface Found {
  item: PracticeItem;
  nodeId: string;
  nodeTitle: string;
  rigTitle: string;
  layerHash: string | undefined;
  overlayHash: string | undefined;
}

/** A practice item of a loaded rig, by its canonical id. */
function findItem(cache: RigCache, rigUuid: string, itemId: string): Found | undefined {
  const loaded = cache.get(rigUuid);
  if (!loaded) return undefined;
  for (const [nodeId, content] of loaded.rig.content) {
    const item = content.practice.find(({ id }) => id === itemId);
    if (!item) continue;
    const level = item.level === undefined ? undefined : levelIndex(item.level);
    const nodeTitle =
      loaded.rig.curriculum?.tracks.flatMap(({ nodes }) => nodes).find(({ id }) => id === nodeId)
        ?.title ?? nodeId;
    return {
      item,
      nodeId,
      nodeTitle,
      rigTitle: loaded.rig.manifest.title,
      layerHash: content.layers.find((layer) => layer.level === level)?.contentHash,
      overlayHash: content.overlays.find(({ bridge }) => bridge === item.bridge)?.contentHash,
    };
  }
  return undefined;
}

function card(found: Found, rigUuid: string, logger: ServerLogger): ReviewCard | undefined {
  const { item } = found;
  const level = item.level === undefined ? null : (levelIndex(item.level) ?? null);
  const base = {
    rigUuid,
    rigTitle: found.rigTitle,
    itemId: item.id,
    nodeId: found.nodeId,
    nodeTitle: found.nodeTitle,
    level,
  };
  if (item.kind === "choice") {
    const payload = choicePayloadSchema.safeParse(item.payload);
    const contentHash = item.bridge === undefined ? found.layerHash : found.overlayHash;
    if (!payload.success || !contentHash) {
      logger.warn({ item: item.id }, "skipping a review card with an invalid payload");
      return undefined;
    }
    return {
      ...base,
      kind: "choice",
      contentHash,
      bridgeId: item.bridge ?? null,
      prompt: payload.data.prompt,
      options: payload.data.options,
      multiple: payload.data.answer.length > 1,
    };
  }
  if (item.kind === "flashcard") {
    const payload = flashcardPayloadSchema.safeParse(item.payload);
    if (!payload.success) {
      logger.warn({ item: item.id }, "skipping a review card with an invalid payload");
      return undefined;
    }
    return { ...base, kind: "flashcard", contentHash: item.contentHash, ...payload.data };
  }
  return undefined;
}

export function mountReviewRunRoutes(
  app: Hono,
  {
    db,
    cache,
    clock,
    logger,
    newRunId,
  }: {
    db: LearnerDatabase;
    cache: RigCache;
    clock: Clock;
    logger: ServerLogger;
    newRunId: () => string;
  },
): void {
  app.post("/api/review-runs", async (c) => {
    const { limit, rig } = await jsonBody(c, reviewRunRequestSchema);
    const available = new Set(
      cache.rows.filter(({ availability }) => availability === "available").map(({ uuid }) => uuid),
    );
    const queue = todayQueue(db, clock(), { available, ...(rig === undefined ? {} : { rig }) });
    const candidates: ReviewCard[] = [];
    for (const entry of [...queue.due, ...queue.newFlashcards] as QueueItem[]) {
      if (candidates.length >= RUN_SIZE_MAX) break;
      const found = findItem(cache, entry.rigUuid, entry.itemId);
      const built = found && card(found, entry.rigUuid, logger);
      if (built) candidates.push(built);
    }
    const cards = planRun(candidates, { limit });
    if (!cards.length) throw new ApiError(409, "nothing_due", "Nothing is due for review");
    const runId = newRunId();
    startRun(db, { runId, itemCount: cards.length }, clock);
    return c.json({ runId, cards }, 201);
  });

  app.post("/api/review-runs/:id/ratings", async (c) => {
    const { id } = validate(reviewRunParamsSchema, c.req.param());
    const request = await jsonBody(c, ratingRequestSchema);
    const aliases = loadAliases(db, request.rigUuid);
    const status = runStatus(db, aliases, id);
    if (status === "not_found") throw new ApiError(404, "not_found", "Review run not found");
    if (status.finished) throw new ApiError(409, "run_finished", "This review run is finished");
    const row = cache.rows.find(({ uuid }) => uuid === request.rigUuid);
    if (row?.availability !== "available")
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    const itemId = aliases.item(request.rigUuid, request.itemId);
    const found = findItem(cache, request.rigUuid, itemId);
    const { item } = found ?? {};
    if (
      !found ||
      !item ||
      item.retired ||
      !item.reviewable ||
      (item.kind !== "choice" && item.kind !== "flashcard")
    )
      throw new ApiError(422, "invalid_request", "Unknown review card", [
        { path: "itemId", message: "Not a reviewable practice item of this rig" },
      ]);
    if (flaggedItemIds(db, aliases, request.rigUuid).has(itemId))
      throw new ApiError(409, "question_flagged", "This question has an open report");
    let rating: ReviewRating;
    let graded: Pick<RatingResult, "correct" | "correctIds" | "explanation"> = {};
    if (item.kind === "choice") {
      const payload = choicePayloadSchema.safeParse(item.payload);
      if (!payload.success) throw new ApiError(422, "invalid_request", "Invalid review card");
      if (!request.choice)
        throw new ApiError(422, "invalid_request", "Choose an answer", [
          { path: "choice", message: "A choice card needs the chosen option ids" },
        ]);
      const options = new Set(payload.data.options.map((option) => option.id));
      if (!request.choice.every((option) => options.has(option)))
        throw new ApiError(422, "invalid_request", "Unknown option", [
          { path: "choice", message: "Every choice must be one of the question's options" },
        ]);
      const { correct } = gradeChoice(payload.data, request.choice);
      rating = correct ? 3 : 1;
      graded = {
        correct,
        correctIds: payload.data.answer,
        explanation: payload.data.explanation,
      };
    } else {
      if (request.rating === undefined)
        throw new ApiError(422, "invalid_request", "Rate the card", [
          { path: "rating", message: "A flashcard needs a rating from 1 to 4" },
        ]);
      rating = request.rating as ReviewRating;
    }
    const level = item.level === undefined ? null : (levelIndex(item.level) ?? null);
    const outcome = settled(db, clock, logger, (fixed) =>
      rateItem(
        db,
        aliases,
        {
          runId: id,
          rigUuid: request.rigUuid,
          nodeId: found.nodeId,
          itemId,
          level,
          kind: item.kind,
          rating,
        },
        fixed,
      ),
    );
    if (outcome === "not_found") throw new ApiError(404, "not_found", "Review run not found");
    if (outcome === "run_finished")
      throw new ApiError(409, "run_finished", "This review run is finished");
    if (outcome === "already_rated")
      throw new ApiError(409, "already_rated", "This card was already rated in this run");
    return c.json<RatingResult>({ rating, ...graded, ...outcome });
  });

  app.post("/api/review-runs/:id/finish", (c) => {
    const { id } = validate(reviewRunParamsSchema, c.req.param());
    const outcome = settled(db, clock, logger, (fixed) =>
      finishRun(db, loadAliases(db), id, fixed),
    );
    if (outcome === "not_found") throw new ApiError(404, "not_found", "Review run not found");
    if (outcome === "run_finished")
      throw new ApiError(409, "run_finished", "This review run is finished");
    const status = runStatus(db, loadAliases(db), id);
    return c.json<RunSummary>({
      questsCompleted: status === "not_found" ? [] : questsCompletedSince(db, status.startId),
      runId: id,
      ...outcome,
      byRig: outcome.byRig.map((row) => ({
        ...row,
        rigTitle: cache.rows.find((r) => r.uuid === row.rigUuid)?.title ?? row.rigUuid,
      })),
    });
  });
}
