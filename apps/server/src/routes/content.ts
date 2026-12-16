import {
  indexNodes,
  type LayerBody,
  layerParamsSchema,
  levelId,
  levelIndex,
  nodeParamsSchema,
  type OverlayBody,
  type SourceEntry,
} from "@learn-rig/contract";
import { activeBridges, type LearnerDatabase } from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, validate } from "../errors.js";
import type { RigCache } from "../rig-cache.js";

export function resolveNode(
  cache: RigCache,
  { sqlite }: LearnerDatabase,
  ref: string,
  requestedId: string,
) {
  const row = cache.resolve(ref);
  const loaded = cache.get(row.uuid);
  if (!loaded) throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
  const nodes = indexNodes(loaded.rig.curriculum);
  const alias = sqlite
    .prepare<[string, string], { canonical_id: string }>(
      "SELECT canonical_id FROM idx_id_alias WHERE rig_uuid = ? AND entity = 'node' AND alias_id = ?",
    )
    .get(row.uuid, requestedId);
  const canonicalId = alias?.canonical_id ?? requestedId;
  const info = nodes.get(canonicalId);
  if (!info) throw new ApiError(404, "not_found", "Node not found");
  return { row, loaded, canonicalId, info, content: loaded.rig.content.get(canonicalId) };
}

function stripPosition(_key: string, value: unknown): unknown {
  if (_key === "position") return undefined;
  if (value instanceof Map)
    return Object.fromEntries([...value].map(([key, entry]) => [key, entry ?? null]));
  if (value && typeof value === "object" && "type" in value) {
    const { type } = value;
    if (type === "html" || type === "image" || type === "imageReference")
      return { type: "text", value: "" };
    if (
      "url" in value &&
      typeof value.url === "string" &&
      !/^(?:https:|mailto:|node:)/i.test(value.url)
    ) {
      return { ...value, url: "" };
    }
  }
  return value;
}

function sourceSummary({ via, id, section, fetchedAt }: SourceEntry) {
  const detail =
    via.type === "web"
      ? {
          via: { type: via.type, tool: via.tool },
          ...(/^https:\/\//i.test(via.url) ? { url: via.url } : { label: via.tool }),
        }
      : via.type === "mcp"
        ? { via: { type: via.type, source: via.source, tool: via.tool }, label: via.source }
        : { via: { type: via.type, source: via.source }, label: via.path };
  return { ...detail, id, section, fetchedAt };
}

export function mountContentRoutes(app: Hono, db: LearnerDatabase, cache: RigCache): void {
  app.get("/api/rigs/:rig/nodes/:node", (c) => {
    const { rig, node: requestedId } = validate(nodeParamsSchema, c.req.param());
    const { row, canonicalId, info, content } = resolveNode(cache, db, rig, requestedId);
    const layers = db.sqlite
      .prepare<
        [string, string],
        {
          level: number;
          status: string;
          contentHash: string;
          wordCount: number;
        }
      >(
        "SELECT level, status, content_hash AS contentHash, word_count AS wordCount FROM idx_layer WHERE rig_uuid = ? AND node_id = ? ORDER BY level",
      )
      .all(row.uuid, canonicalId)
      .map((layer) => ({ ...layer, levelId: levelId(layer.level) }));
    const bridges = db.sqlite
      .prepare(
        "SELECT bridge_id AS bridge, status, content_hash AS contentHash FROM idx_bridge_entry WHERE rig_uuid = ? AND node_id = ? ORDER BY bridge_id",
      )
      .all(row.uuid, canonicalId);
    const prerequisites = db.sqlite
      .prepare("SELECT requires_node_id FROM idx_prerequisite WHERE rig_uuid = ? AND node_id = ?")
      .pluck()
      .all(row.uuid, canonicalId);
    const unlocks = db.sqlite
      .prepare(
        "SELECT node_id FROM idx_prerequisite WHERE rig_uuid = ? AND requires_node_id = ? ORDER BY node_id",
      )
      .pluck()
      .all(row.uuid, canonicalId);
    const practice = { follow_up: 0, flashcard: 0, scenario: 0 };
    for (const item of content?.practice ?? []) if (!item.retired) practice[item.role]++;
    return c.json({
      ...info.node,
      retired: info.retired,
      canonicalId,
      requestedId,
      track: { id: info.track.id, title: info.track.title },
      layers,
      bridges,
      practice,
      prerequisites,
      unlocks,
    });
  });

  app.get("/api/rigs/:rig/nodes/:node/layers/:level", (c) => {
    const { rig, node, level } = validate(layerParamsSchema, c.req.param());
    const { row, loaded, content } = resolveNode(cache, db, rig, node);
    const index = levelIndex(level);
    if (index === undefined || index >= loaded.rig.manifest.levels.length)
      throw new ApiError(404, "not_found", "Level not found");
    const layer = content?.layers.find(({ level }) => level === index);
    if (!layer)
      throw new ApiError(
        404,
        "layer_missing",
        "Layer has not been written",
        (content?.layers ?? []).map(({ level }) => ({
          path: levelId(level),
          message: "Available level",
        })),
      );
    const bridgeId = activeBridges(db).get(row.uuid);
    const overlay = content?.overlays.find(({ bridge }) => bridge === bridgeId);
    const bridge: (OverlayBody & { id: string; contentHash: string }) | null = overlay
      ? {
          id: overlay.bridge,
          contentHash: overlay.contentHash,
          mappings: overlay.mappings,
          falseFriends: overlay.falseFriends,
          breaks: overlay.breaks,
          links: overlay.links,
        }
      : null;
    const body: LayerBody = {
      hunches: layer.hunches,
      beats: layer.beats,
      cheatsheets: layer.cheatsheets,
      outline: layer.outline,
      links: layer.links,
      kindsUsed: layer.kindsUsed,
      wordCount: layer.wordCount,
    };
    const citations = new Set([
      ...layer.beats.flatMap(({ cite }) => cite),
      ...layer.cheatsheets.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)),
      ...(overlay?.mappings.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)) ?? []),
    ]);
    const records = new Map(content?.sources.map((source) => [source.id, source]));
    const sources = [...citations].flatMap((id) => {
      const source = records.get(id);
      return source ? [sourceSummary(source)] : [];
    });
    return c.body(
      JSON.stringify(
        {
          body,
          bridge,
          sources,
          contentHash: layer.contentHash,
          meta: layer.meta ? { status: layer.meta.status, generated: layer.meta.generated } : null,
          problems: loaded.diagnostics.filter(({ file }) => file === layer.file),
        },
        stripPosition,
      ),
      200,
      { "Content-Type": "application/json; charset=UTF-8" },
    );
  });
}
