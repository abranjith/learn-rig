import {
  type ChoicePayload,
  choicePayloadSchema,
  levelId,
  levelIndex,
  type NodeContent,
  type PracticeItem,
} from "@learn-rig/contract";
import { activeBridges, type LearnerDatabase } from "@learn-rig/store";
import { ApiError } from "./errors.js";
import type { ServerLogger } from "./logger.js";
import type { RigCache } from "./rig-cache.js";
import { resolveNode } from "./routes/content.js";

export interface PoolItem {
  itemId: string;
  bridgeId: string | null;
  /** The version a report quotes: the layer, or the overlay entry for a bridge question. */
  contentHash: string;
  kind: string;
  payload: ChoicePayload;
}

/** Resolves an available rig, a node (aliases followed) and a written level, or throws. */
export function resolveLayer(
  cache: RigCache,
  db: LearnerDatabase,
  rigRef: string,
  nodeRef: string,
  level: string,
) {
  const resolved = resolveNode(cache, db, rigRef, nodeRef);
  if (resolved.row.availability !== "available")
    throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
  const index = levelIndex(level);
  if (index === undefined)
    throw new ApiError(422, "invalid_request", "Invalid level", [
      { path: "level", message: "A level is written L0 to L4" },
    ]);
  if (index >= resolved.loaded.rig.manifest.levels.length)
    throw new ApiError(404, "not_found", "Level not found");
  const layer = resolved.content?.layers.find((candidate) => candidate.level === index);
  if (!layer) throw new ApiError(404, "layer_missing", "Layer has not been written");
  return { ...resolved, index, layer };
}

function poolItem(
  content: NodeContent,
  item: PracticeItem,
  layerHash: string,
  logger: ServerLogger,
): PoolItem | undefined {
  const payload = choicePayloadSchema.safeParse(item.payload);
  if (!payload.success) {
    logger.warn({ item: item.id }, "skipping a follow-up question with an invalid payload");
    return undefined;
  }
  const bridgeId = item.bridge ?? null;
  const contentHash =
    bridgeId === null
      ? layerHash
      : content.overlays.find(({ bridge }) => bridge === bridgeId)?.contentHash;
  if (!contentHash) return undefined;
  return { itemId: item.id, bridgeId, contentHash, kind: item.kind, payload: payload.data };
}

/**
 * The follow-up questions of one layer: active `choice` items at that level, with no bridge or,
 * unless `allBridges`, only the rig's active bridge.
 */
export function layerPool(
  db: LearnerDatabase,
  { row, content, index, layer }: ReturnType<typeof resolveLayer>,
  logger: ServerLogger,
  { allBridges = false } = {},
): PoolItem[] {
  if (!content) return [];
  const active = activeBridges(db).get(row.uuid) ?? null;
  const level = levelId(index);
  return content.practice.flatMap((item) => {
    if (item.retired || item.role !== "follow_up" || item.kind !== "choice") return [];
    if (item.level !== level) return [];
    if (item.bridge !== undefined && !allBridges && item.bridge !== active) return [];
    const result = poolItem(content, item, layer.contentHash, logger);
    return result ? [result] : [];
  });
}
