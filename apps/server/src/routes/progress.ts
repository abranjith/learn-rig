import {
  indexNodes,
  levelId,
  type Profile,
  type RigMastery,
  rigParamsSchema,
  type Today,
} from "@learn-rig/contract";
import {
  type CatalogRow,
  type Clock,
  createArenaRepository,
  estimateMinutes,
  type LearnerDatabase,
  learningDay,
  loadAliases,
  type NodeTrack,
  planRun,
  profileRigs,
  progressSummary,
  questsForDay,
  type RecentReplayBest,
  readProgressEvents,
  recentReplayBests,
  rigMastery,
  type SuggestRig,
  suggestNextNodes,
  todayQueue,
} from "@learn-rig/store";
import type { Hono } from "hono";
import { challengeCounts } from "../arena/challenge-counts.js";
import { validate } from "../errors.js";
import type { RigCache } from "../rig-cache.js";

/** Tracks and roles of a loaded rig's active nodes, for `applied` mastery (FEAT-012). */
export function nodeTracks(cache: RigCache, uuid: string): Map<string, NodeTrack> | undefined {
  const loaded = cache.get(uuid);
  if (!loaded) return undefined;
  return new Map(
    [...indexNodes(loaded.rig.curriculum)]
      .filter(([, info]) => !info.retired)
      .map(([id, info]) => [id, { trackId: info.track.id, role: info.node.role }]),
  );
}

/** Active node ids of a loaded rig, in curriculum order. */
export function activeNodeIds(cache: RigCache, uuid: string): string[] | undefined {
  const loaded = cache.get(uuid);
  if (!loaded) return undefined;
  return [...indexNodes(loaded.rig.curriculum)]
    .filter(([, info]) => !info.retired)
    .map(([id]) => id);
}

function suggestionInput(
  db: LearnerDatabase,
  cache: RigCache,
  row: CatalogRow,
): SuggestRig | undefined {
  const loaded = cache.get(row.uuid);
  if (loaded?.rig.curriculum?.status !== "approved") return undefined;
  const active = [...indexNodes(loaded.rig.curriculum)].filter(([, info]) => !info.retired);
  const activeIds = new Set(active.map(([id]) => id));
  const nodes = active.map(([id, { node }]) => {
    const levels = (loaded.rig.content.get(id)?.layers ?? []).map(({ level }) => level);
    return {
      id,
      title: node.title,
      role: node.role,
      // A removed prerequisite no longer blocks a topic, the same rule as the course map.
      requires: node.requires.filter((required) => activeIds.has(required)),
      firstLevel: levels.length ? levelId(Math.min(...levels)) : undefined,
    };
  });
  const lastReadEventId =
    (db.sqlite
      .prepare("SELECT max(id) FROM progress_event WHERE rig_uuid = ? AND type = 'layer_read'")
      .pluck()
      .get(row.uuid) as number | null) ?? 0;
  const { nodes: mastery } = rigMastery(
    db,
    row.uuid,
    nodes.map(({ id }) => id),
    nodeTracks(cache, row.uuid),
  );
  return {
    uuid: row.uuid,
    title: row.title,
    lastReadEventId,
    nodes,
    mastery: new Map(Object.entries(mastery)),
  };
}

export function mountProgressRoutes(
  app: Hono,
  { db, cache, clock }: { db: LearnerDatabase; cache: RigCache; clock: Clock },
): void {
  app.get("/api/rigs/:rig/mastery", (c) => {
    const { rig } = validate(rigParamsSchema, c.req.param());
    const row = cache.resolve(rig);
    return c.json<RigMastery>(
      rigMastery(db, row.uuid, activeNodeIds(cache, row.uuid), nodeTracks(cache, row.uuid)),
    );
  });

  const arena = createArenaRepository(db, clock);
  /**
   * Looks up a replay best's topic title, only when it can still be opened: an available course,
   * an active topic and a written depth. Each course's node index is built once per request.
   */
  function recentBestTitles() {
    const indexes = new Map<string, ReturnType<typeof indexNodes> | undefined>();
    return ({ rigUuid, nodeId, level }: RecentReplayBest) => {
      const loaded = cache.get(rigUuid);
      if (!indexes.has(rigUuid))
        indexes.set(
          rigUuid,
          loaded && cache.rows.some((r) => r.uuid === rigUuid && r.availability === "available")
            ? indexNodes(loaded.rig.curriculum)
            : undefined,
        );
      const info = indexes.get(rigUuid)?.get(nodeId);
      if (
        !info ||
        info.retired ||
        !loaded?.rig.content.get(nodeId)?.layers.some((l) => l.level === level)
      )
        return undefined;
      return info.node.title;
    };
  }

  app.get("/api/profile", (c) => {
    const { events } = readProgressEvents(db);
    const aliases = loadAliases(db);
    const recentBestTitle = recentBestTitles();
    return c.json<Profile>({
      summary: progressSummary(db, clock(), events, aliases),
      recentBests: recentReplayBests(db, 3, events, aliases, (best) =>
        Boolean(recentBestTitle(best)),
      ).flatMap((best) => {
        const nodeTitle = recentBestTitle(best);
        if (!nodeTitle) return [];
        const { level, ...rest } = best;
        return [{ ...rest, nodeTitle, depth: level }];
      }),
      rigs: profileRigs(
        db,
        cache.rows.map((row) => ({
          uuid: row.uuid,
          humanId: row.humanId,
          title: row.title,
          availability: row.availability,
          activeNodes: activeNodeIds(cache, row.uuid),
          tracks: nodeTracks(cache, row.uuid),
        })),
      ).map((r) => ({
        ...r,
        challenges: challengeCounts(
          db,
          r.availability === "available" ? cache.get(r.uuid) : undefined,
          arena,
        ),
      })),
    });
  });

  app.get("/api/today", (c) => {
    const now = clock();
    const available = cache.rows.filter(({ availability }) => availability === "available");
    const queue = todayQueue(db, now, { available: new Set(available.map(({ uuid }) => uuid)) });
    const cards = planRun([...queue.due, ...queue.newFlashcards]);
    const byRig = available
      .map((row) => ({
        rigUuid: row.uuid,
        rigId: row.humanId,
        title: row.title,
        due: queue.due.filter(({ rigUuid }) => rigUuid === row.uuid).length,
        newFlashcards: queue.newFlashcards.filter(({ rigUuid }) => rigUuid === row.uuid).length,
      }))
      .filter(({ due, newFlashcards }) => due + newFlashcards > 0)
      .sort((a, b) => a.title.localeCompare(b.title));
    const suggestions = suggestNextNodes(
      available.flatMap((row) => suggestionInput(db, cache, row) ?? []),
    );
    const { events } = readProgressEvents(db);
    const aliases = loadAliases(db);
    const day = learningDay(db, now);
    const hasLayers = available.some((row) =>
      [...(cache.get(row.uuid)?.rig.content.values() ?? [])].some((node) => node.layers.length > 0),
    );
    return c.json<Today>({
      quests: hasLayers ? questsForDay(db, day, events, aliases) : [],
      run: { cards: cards.length, minutes: estimateMinutes(cards) },
      localDay: day,
      summary: progressSummary(db, now, events, aliases),
      due: {
        total: queue.due.length + queue.newFlashcards.length,
        newFlashcards: queue.newFlashcards.length,
        byRig,
      },
      unavailable: queue.unavailable,
      suggestions,
    });
  });
}
