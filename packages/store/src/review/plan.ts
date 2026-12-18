import { RUN_SIZE_MAX } from "@learn-rig/contract";
import { PROGRESS_RULES } from "../progress/rules.js";
import type { QueueItem } from "./queue.js";

type Card = Pick<QueueItem, "rigUuid" | "nodeId" | "kind">;
type Budget = { runTargetMinutes: number; cardSeconds: { choice: number; flashcard: number } };
function seconds(card: Pick<Card, "kind">, rules: Budget) {
  return card.kind === "flashcard" ? rules.cardSeconds.flashcard : rules.cardSeconds.choice;
}
export function estimateMinutes(
  cards: readonly Pick<Card, "kind">[],
  rules: Budget = PROGRESS_RULES,
) {
  return Math.ceil(cards.reduce((n, c) => n + seconds(c, rules), 0) / 60);
}
/** Rotate rigs in first-seen order. Within each rig prefer a different topic. */
export function interleave<T extends Card>(cards: readonly T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const card of cards) {
    const group = groups.get(card.rigUuid);
    if (group) group.push(card);
    else groups.set(card.rigUuid, [card]);
  }
  const result: T[] = [];
  while (groups.size) {
    for (const [rig, group] of groups) {
      const index = group.findIndex((c) => c.nodeId !== result.at(-1)?.nodeId);
      const [next] = group.splice(Math.max(0, index), 1);
      if (next) result.push(next);
      if (!group.length) groups.delete(rig);
    }
  }
  return result;
}
/** Select by queue priority before changing presentation order. */
export function planRun<T extends Card>(
  candidates: readonly T[],
  { limit, rules = PROGRESS_RULES }: { limit?: number | undefined; rules?: Budget } = {},
) {
  const selected: T[] = [];
  let remaining = rules.runTargetMinutes * 60;
  for (const card of candidates) {
    if (selected.length >= Math.min(limit ?? RUN_SIZE_MAX, RUN_SIZE_MAX)) break;
    remaining -= seconds(card, rules);
    if (limit === undefined && selected.length && remaining < 0) break;
    selected.push(card);
  }
  return interleave(selected);
}
