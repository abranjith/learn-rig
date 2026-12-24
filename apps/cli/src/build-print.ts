import type { BuildPart, BuildTotals } from "@learn-rig/contract";
import { plain } from "./plan-print.js";
export function partTitle(part: BuildPart) {
  return `Part ${part.index} of ${part.of}: ${plain(part.title)}`;
}
export function printPlan(parts: BuildPart[], { lessons, challenges }: BuildTotals) {
  return [
    ...parts.map((p) => `${partTitle(p)} (${p.state}, ${p.done}/${p.total})`),
    `${lessons.done} of ${lessons.total} lessons, ${challenges.done} of ${challenges.total} challenges`,
    "",
  ].join("\n");
}
