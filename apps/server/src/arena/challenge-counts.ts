import {
  type ArenaTrack,
  indexNodes,
  type PracticeItem,
  type ScenarioPayload,
  scenarioPayloadSchema,
} from "@learn-rig/contract";
import {
  type createArenaRepository,
  type LearnerDatabase,
  type LoadedRig,
  scenarioStatus,
} from "@learn-rig/store";
/** A scenario of the loaded rig, by its current id. */
export interface ScenarioEntry {
  readonly item: PracticeItem;
  readonly payload: ScenarioPayload;
  readonly nodeId: string;
  readonly trackId: string;
  /** The item, its node or its track is retired. */
  readonly retired: boolean;
}

export function scenarioEntries(loaded: LoadedRig) {
  const nodes = indexNodes(loaded.rig.curriculum);
  const out = new Map<string, ScenarioEntry>();
  for (const [nodeId, content] of loaded.rig.content) {
    const info = nodes.get(nodeId);
    if (info === undefined) continue;
    for (const item of content.practice) {
      if (item.kind !== "scenario" || out.has(item.id)) continue;
      const parsed = scenarioPayloadSchema.safeParse(item.payload);
      if (!parsed.success) continue;
      out.set(item.id, {
        item,
        payload: parsed.data,
        nodeId,
        trackId: info.track.id,
        retired: item.retired || info.retired,
      });
    }
  }
  return out;
}

export const dimensionMax = (dimension: ScenarioPayload["rubric"]["dimensions"][number]) =>
  dimension.properties.reduce((sum, property) => sum + property.points, 0);
export const scenarioMax = (payload: ScenarioPayload) =>
  payload.rubric.dimensions.reduce((sum, dimension) => sum + dimensionMax(dimension), 0);

/** Every id an attempt at this scenario may be stored under: the current id and its aliases. */
export const scenarioIds = (db: LearnerDatabase, rigUuid: string, entry: ScenarioEntry) => {
  const aliases = db.sqlite
    .prepare<[string, string], { id: string }>(
      "SELECT alias_id AS id FROM idx_id_alias WHERE rig_uuid = ? AND entity = 'item' AND canonical_id = ?",
    )
    .all(rigUuid, entry.item.id)
    .map(({ id }) => id);
  return [...new Set([entry.item.id, ...entry.item.formerly, ...aliases])];
};

/** Count only playable chapters. A later pending attempt cannot undo a passing grade. */
export function challengeCounts(
  db: LearnerDatabase,
  loaded: LoadedRig | undefined,
  repo: ReturnType<typeof createArenaRepository>,
  onTrack?: (track: ArenaTrack) => void,
) {
  if (!loaded) return { total: 0, won: 0 };
  const entries = scenarioEntries(loaded);
  const uuid = loaded.rig.manifest.uuid;
  let total = 0;

  let passed = 0;
  for (const track of loaded.rig.curriculum?.tracks ?? []) {
    if (track.retired) continue;
    const boss = track.nodes.find((node) => node.role === "boss" && !node.retired);
    if (boss === undefined) continue;
    let bossPassed = false;
    const scenarios = [...entries.values()]
      .filter((entry) => entry.nodeId === boss.id && !entry.retired)
      .map((entry) => {
        const attempts = repo.listAttempts(uuid, scenarioIds(db, uuid, entry));
        const status = scenarioStatus(attempts);
        if (attempts.some((a) => a.rounds.some((r) => r.status === "graded" && r.isPassed))) {
          bossPassed = true;
        }
        const best = attempts
          .flatMap((attempt) => attempt.rounds)
          .filter((r) => r.status === "graded" && r.score !== null && r.maxScore !== null)
          .sort(
            (a, b) => (b.score ?? 0) / (b.maxScore ?? 1) - (a.score ?? 0) / (a.maxScore ?? 1),
          )[0];
        return {
          id: entry.item.id,
          title: entry.payload.title,
          maxScore: scenarioMax(entry.payload),
          passPoints: entry.payload.rubric.passPoints,
          status,
          ...(best?.score != null && best.maxScore != null
            ? { best: { score: best.score, maxScore: best.maxScore } }
            : {}),
          attempts: attempts.length,
        };
      });
    if (bossPassed) passed++;
    if (scenarios.length) total++;
    onTrack?.({
      trackId: track.id,
      title: track.title,
      boss: { nodeId: boss.id, title: boss.title, mastery: "unseen" },
      scenarios,
    });
  }
  return { total, won: passed };
}
