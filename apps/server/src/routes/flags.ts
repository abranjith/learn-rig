import {
  choicePayloadSchema,
  type FlagGroup,
  type FlagTarget,
  flagParamsSchema,
  flagRequestSchema,
  flagSchema,
  indexNodes,
  levelId,
  rigParamsSchema,
} from "@learn-rig/contract";
import {
  type Clock,
  dismissFlag,
  type LearnerDatabase,
  type OpenFlag,
  openFlags,
  recordFlag,
} from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody, validate } from "../errors.js";
import type { RigCache } from "../rig-cache.js";
import { resolveNode } from "./content.js";

function targetVersion({ content, loaded }: ReturnType<typeof resolveNode>, target: FlagTarget) {
  if ("level" in target) {
    const layer = content?.layers.find(({ level }) => level === target.level);
    if (!layer) return;
    if (
      target.type === "beat"
        ? layer.beats.some(({ id }) => id === target.blockId)
        : content?.practice.some(
            (item) =>
              !item.retired &&
              item.role === "follow_up" &&
              item.level === levelId(target.level) &&
              item.id === target.itemId,
          )
    ) {
      return layer.contentHash;
    }
    return;
  }
  if (!loaded.rig.manifest.bridges.some(({ id }) => id === target.bridgeId)) return;
  const overlay = content?.overlays.find(({ bridge }) => bridge === target.bridgeId);
  if (!overlay) return;
  if (
    target.type === "bridge_row"
      ? overlay.mappings.some(({ rows }) => rows.some(({ id }) => id === target.blockId))
      : content?.practice.some(
          (item) =>
            !item.retired &&
            item.role === "follow_up" &&
            item.bridge === target.bridgeId &&
            item.id === target.itemId,
        )
  ) {
    return overlay.contentHash;
  }
}

function targetFromEvent({ bridgeId, level, blockId, itemId }: OpenFlag) {
  if (bridgeId !== null) {
    return blockId !== null
      ? { type: "bridge_row", bridgeId, blockId }
      : { type: "bridge_question", bridgeId, itemId };
  }
  return blockId !== null ? { type: "beat", level, blockId } : { type: "question", level, itemId };
}

const SUBJECT_MAX = 200;
/** A reported question's prompt, cut to the length a flag list shows. */
export function subjectOf(prompt: string): string {
  const text = prompt.replace(/\s+/g, " ").trim();
  return text.length <= SUBJECT_MAX ? text : `${text.slice(0, SUBJECT_MAX - 1).trimEnd()}…`;
}

type Version = {
  nodeId: string;
  level: number | null;
  bridgeId: string | null;
  contentHash: string;
};
const versionKey = ({ nodeId, level, bridgeId }: Omit<Version, "contentHash">) =>
  `${nodeId}/${level ?? ""}/${bridgeId ?? ""}`;

function groupedFlags(db: LearnerDatabase, cache: RigCache, uuid: string): FlagGroup[] {
  const rig = cache.get(uuid)?.rig;
  const nodes = indexNodes(rig?.curriculum);
  const aliases = new Map(
    db.sqlite
      .prepare<[string], { alias: string; canonical: string }>(`
    SELECT alias_id AS alias, canonical_id AS canonical FROM idx_id_alias WHERE rig_uuid = ? AND entity = 'node'
  `)
      .all(uuid)
      .map(({ alias, canonical }) => [alias, canonical]),
  );
  const versions = db.sqlite
    .prepare<[string, string], Version>(`
    SELECT node_id AS nodeId, level, NULL AS bridgeId, content_hash AS contentHash FROM idx_layer WHERE rig_uuid = ?
    UNION ALL
    SELECT node_id, NULL, bridge_id, content_hash FROM idx_bridge_entry WHERE rig_uuid = ?
  `)
    .all(uuid, uuid);
  const hashes = new Map(versions.map((version) => [versionKey(version), version.contentHash]));
  const groups = new Map<string, FlagGroup>();
  for (const event of openFlags(db, uuid)) {
    const nodeId = aliases.get(event.nodeId) ?? event.nodeId;
    const key = versionKey({ ...event, nodeId });
    const info = nodes.get(nodeId);
    if (hashes.get(key) !== event.contentHash || !info) continue;
    const content = rig?.content.get(nodeId);
    const rows =
      event.bridgeId === null
        ? content?.layers.find(({ level }) => level === event.level)?.beats
        : content?.overlays
            .find(({ bridge }) => bridge === event.bridgeId)
            ?.mappings.flatMap(({ rows }) => rows);
    const index =
      event.blockId === null ? -1 : (rows?.findIndex(({ id }) => id === event.blockId) ?? -1);
    const prompt =
      event.itemId === null
        ? undefined
        : choicePayloadSchema.safeParse(
            content?.practice.find(({ id }) => id === event.itemId)?.payload,
          ).data?.prompt;
    const flag = flagSchema.safeParse({
      id: event.id,
      nodeId,
      target: targetFromEvent(event),
      reason: event.reason,
      note: event.note,
      createdAt: event.occurredAt,
      ...(index >= 0 ? { position: index + 1 } : {}),
      ...(prompt === undefined ? {} : { subject: subjectOf(prompt) }),
    });
    if (!flag.success) continue;
    let group = groups.get(key);
    if (!group) {
      group = {
        nodeId,
        nodeTitle: info.node.title,
        level: event.level,
        bridgeId: event.bridgeId,
        contentHash: event.contentHash,
        flags: [],
      };
      groups.set(key, group);
    }
    group.flags.push(flag.data);
  }
  const rank = new Map([...nodes.keys()].map((id, index) => [id, index]));
  for (const group of groups.values())
    group.flags.sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
  return [...groups.values()].sort(
    (a, b) =>
      (rank.get(a.nodeId) ?? 0) - (rank.get(b.nodeId) ?? 0) ||
      (a.level ?? Infinity) - (b.level ?? Infinity) ||
      (a.bridgeId ?? "").localeCompare(b.bridgeId ?? ""),
  );
}

export function mountFlagRoutes(
  app: Hono,
  db: LearnerDatabase,
  cache: RigCache,
  clock: Clock,
): void {
  app.post("/api/rigs/:rig/flags", async (c) => {
    const { rig } = validate(rigParamsSchema, c.req.param());
    const request = await jsonBody(c, flagRequestSchema);
    const row = cache.resolve(rig);
    if (row.availability !== "available")
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    const resolved = resolveNode(cache, db, row.uuid, request.nodeId);
    const hash = targetVersion(resolved, request.target);
    if (!hash)
      throw new ApiError(422, "invalid_request", "Unknown flag target", [
        { path: "target", message: "The reported beat, mapping row or question does not exist" },
      ]);
    if (hash !== request.contentHash)
      throw new ApiError(
        409,
        "stale_content",
        "This content changed; reload to see the new version",
      );
    const { flag, created } = recordFlag(
      db,
      { ...request, rigUuid: row.uuid, nodeId: resolved.canonicalId },
      clock,
    );
    return c.json(flag, created ? 201 : 200);
  });
  app.get("/api/rigs/:rig/flags", (c) => {
    const { rig } = validate(rigParamsSchema, c.req.param());
    const row = cache.resolve(rig);
    if (row.availability !== "available")
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    return c.json(groupedFlags(db, cache, row.uuid));
  });
  app.delete("/api/rigs/:rig/flags/:id", (c) => {
    const { rig, id } = validate(flagParamsSchema, c.req.param());
    const result = dismissFlag(db, cache.resolve(rig).uuid, id, clock);
    if (result === "not_found") throw new ApiError(404, "not_found", "Flag not found");
    if (result === "already_dismissed")
      throw new ApiError(409, "already_dismissed", "Flag already dismissed");
    return c.json({ id, ...result });
  });
}
