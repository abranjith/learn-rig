import type { Quest } from "@learn-rig/contract";
import { goals } from "../../copy/game.js";
export function questTitle({ kind, target }: Pick<Quest, "kind" | "target">) {
  return goals[kind](target);
}
