/** FNV-1a, 32 bits: a small stable hash for ordering, not for security. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export type DrawStatus = "unanswered" | "answered" | "flagged";

export interface DrawResult<T> {
  items: { item: T; status: DrawStatus }[];
  poolSize: number;
  unansweredCount: number;
  answeredCount: number;
  flaggedCount: number;
}

/**
 * Pure: picks the follow-up questions shown after a layer.
 *
 * Flagged questions are never offered for answering; one answered since the reset is still shown,
 * as flagged. Unanswered questions come first, in an order fixed by the seed and each item's id
 * (so a reload shows the same questions and new items don't reshuffle old ones). Answered ones
 * fill the rest, most recently answered first.
 */
export function drawQuestions<T extends { itemId: string }>({
  pool,
  answered,
  flagged,
  count,
  seed,
}: {
  pool: readonly T[];
  /** Item id → the event id of its latest answer since the reset. */
  answered: ReadonlyMap<string, number>;
  flagged: ReadonlySet<string>;
  count: number;
  seed: string;
}): DrawResult<T> {
  const unanswered = pool
    .filter(({ itemId }) => !answered.has(itemId) && !flagged.has(itemId))
    .map((item) => ({ item, key: fnv1a(`${seed}:${item.itemId}`) }))
    .sort((a, b) => a.key - b.key || a.item.itemId.localeCompare(b.item.itemId))
    .map(({ item }) => ({ item, status: "unanswered" as const }));
  const done = pool
    .filter(({ itemId }) => answered.has(itemId))
    .sort((a, b) => (answered.get(b.itemId) ?? 0) - (answered.get(a.itemId) ?? 0))
    .map((item) => ({
      item,
      status: flagged.has(item.itemId) ? ("flagged" as const) : ("answered" as const),
    }));
  return {
    items: [...unanswered, ...done].slice(0, Math.max(0, count)),
    poolSize: pool.length,
    unansweredCount: unanswered.length,
    answeredCount: done.length,
    flaggedCount: pool.filter(({ itemId }) => flagged.has(itemId)).length,
  };
}
