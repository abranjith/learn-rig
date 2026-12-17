import type { LearnerDatabase } from "../db/open.js";
import { flaggedItemIds } from "../flags/open-flags.js";
import { learningDay } from "../ledger/append.js";
import { localDay } from "../ledger/local-day.js";
import { type Aliases, loadAliases } from "../progress/aliases.js";
import { PROGRESS_RULES } from "../progress/rules.js";
import { reviewStates } from "./state.js";

export interface QueueItem {
  rigUuid: string;
  /** Canonical item id. */
  itemId: string;
  nodeId: string;
  level: number | null;
  kind: string;
  role: string;
  bridgeId: string | null;
  /** `null` for a new flashcard with no review row yet. */
  dueAt: number | null;
}

export interface TodayQueue {
  due: QueueItem[];
  newFlashcards: QueueItem[];
  /** Due items skipped because their rig is unavailable or the item is gone. */
  unavailable: number;
}

interface IndexItem {
  nodeId: string;
  level: number | null;
  kind: string;
  role: string;
  bridgeId: string | null;
  isRetired: number;
  isReviewable: number;
}

function indexItems({ sqlite }: LearnerDatabase, rigUuid: string): Map<string, IndexItem> {
  return new Map(
    sqlite
      .prepare<[string], IndexItem & { itemId: string }>(`
      SELECT item_id AS itemId, node_id AS nodeId, level, kind, role, bridge_id AS bridgeId,
        is_retired AS isRetired, is_reviewable AS isReviewable
      FROM idx_practice_item WHERE rig_uuid = ?
    `)
      .all(rigUuid)
      .map(({ itemId, ...item }) => [itemId, item]),
  );
}

/**
 * The cross-rig Today queue: review items due by `now` (oldest first), then new flashcards of
 * nodes the learner has read, up to the daily new-card limit. Retired and reported items are left
 * out but keep their state; items of unavailable rigs are counted, not served.
 */
export function todayQueue(
  database: LearnerDatabase,
  now: number,
  {
    available,
    rig,
    aliases = loadAliases(database),
    newPerDay = PROGRESS_RULES.newFlashcardsPerDay,
  }: {
    /** Rigs that are available now (catalog status, decided by the caller). */
    available: ReadonlySet<string>;
    rig?: string;
    aliases?: Aliases;
    newPerDay?: number;
  },
): TodayQueue {
  const { sqlite } = database;
  const states = reviewStates(database, rig);
  const items = new Map<string, Map<string, IndexItem>>();
  const flags = new Map<string, Set<string>>();
  const itemsOf = (uuid: string) => {
    let found = items.get(uuid);
    if (!found) {
      found = indexItems(database, uuid);
      items.set(uuid, found);
    }
    return found;
  };
  const flagsOf = (uuid: string) => {
    let found = flags.get(uuid);
    if (!found) {
      found = flaggedItemIds(database, aliases, uuid);
      flags.set(uuid, found);
    }
    return found;
  };

  const due: QueueItem[] = [];
  let unavailable = 0;
  for (const state of states) {
    if (state.dueAt > now) continue;
    if (!available.has(state.rigUuid)) {
      unavailable++;
      continue;
    }
    const itemId = aliases.item(state.rigUuid, state.itemId);
    const item = itemsOf(state.rigUuid).get(itemId);
    if (!item) {
      unavailable++;
      continue;
    }
    if (item.isRetired || !item.isReviewable || flagsOf(state.rigUuid).has(itemId)) continue;
    due.push({ ...item, rigUuid: state.rigUuid, itemId, dueAt: state.dueAt });
  }
  due.sort(
    (a, b) =>
      (a.dueAt ?? 0) - (b.dueAt ?? 0) ||
      a.rigUuid.localeCompare(b.rigUuid) ||
      a.itemId.localeCompare(b.itemId),
  );

  // New flashcards: limited per learning day, counting cards first rated today.
  const today = learningDay(database, now);
  const hour =
    sqlite
      .prepare<[], { hour: number }>(
        "SELECT day_starts_at_hour AS hour FROM learner_setting WHERE id = 1",
      )
      .get()?.hour ?? 0;
  const startedToday = reviewStates(database).filter(
    ({ itemKind, createdAt }) =>
      itemKind === "flashcard" && localDay(new Date(createdAt), hour) === today,
  ).length;
  const room = Math.max(0, newPerDay - startedToday);
  const reviewed = new Set(
    reviewStates(database).map(
      ({ rigUuid, itemId }) => `${rigUuid}\0${aliases.item(rigUuid, itemId)}`,
    ),
  );
  const candidates = sqlite
    .prepare<
      unknown[],
      { rigUuid: string; itemId: string; nodeId: string; level: number | null; kind: string }
    >(`
    SELECT item.rig_uuid AS rigUuid, item.item_id AS itemId, item.node_id AS nodeId, item.level,
      item.kind
    FROM idx_practice_item item
    JOIN idx_node node ON node.rig_uuid = item.rig_uuid AND node.node_id = item.node_id
    JOIN idx_track track ON track.rig_uuid = node.rig_uuid AND track.track_id = node.track_id
    WHERE item.role = 'flashcard' AND item.is_retired = 0 AND item.is_reviewable = 1
      ${rig === undefined ? "" : "AND item.rig_uuid = ?"}
    ORDER BY item.rig_uuid, track.position, node.position, item.item_id
  `)
    .all(...(rig === undefined ? [] : [rig]));
  const read = new Set(
    sqlite
      .prepare<[], { rigUuid: string; nodeId: string }>(
        "SELECT DISTINCT rig_uuid AS rigUuid, node_id AS nodeId FROM progress_event WHERE type = 'layer_read'",
      )
      .all()
      .map(({ rigUuid, nodeId }) => `${rigUuid}\0${aliases.node(rigUuid, nodeId)}`),
  );
  const newFlashcards: QueueItem[] = [];
  for (const card of candidates) {
    if (newFlashcards.length >= room) break;
    if (!available.has(card.rigUuid)) continue;
    if (reviewed.has(`${card.rigUuid}\0${card.itemId}`)) continue;
    if (!read.has(`${card.rigUuid}\0${card.nodeId}`)) continue;
    newFlashcards.push({ ...card, role: "flashcard", bridgeId: null, dueAt: null });
  }
  return { due, newFlashcards, unavailable };
}
