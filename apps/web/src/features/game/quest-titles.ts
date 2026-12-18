import type { Quest } from "@learn-rig/contract";
export function questTitle({ kind, target: n }: Pick<Quest, "kind" | "target">) {
  return {
    read: n === 1 ? "Read a layer" : `Read ${n} layers`,
    correct: `Answer ${n} questions correctly`,
    layers: `Answer questions on ${n} layers`,
    review_run: "Finish a review run",
    recall: `Recall ${n} review cards`,
    combo: `Reach a ×${n} combo`,
  }[kind];
}
