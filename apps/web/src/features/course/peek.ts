import { mapCopy as copy } from "../../copy/map.js";
import { mastery } from "../../copy/mastery.js";
import * as paths from "../../routes/paths.js";
import type { FlowBlock, LaneLayout } from "./layout.js";
export function blockStatus(b: FlowBlock) {
  switch (b.state) {
    case "challenge":
      return b.mastery === "applied" ? copy.passed : copy.challenge;
    case "next":
      return copy.next;
    case "hidden":
      return copy.hiddenState;
    default:
      return mastery[b.mastery];
  }
}
export function blockAction(b: FlowBlock, rig: string) {
  const hidden = b.state === "hidden";
  return b.state === "challenge"
    ? { label: copy.open, target: paths.challenges(rig, b.id) }
    : b.firstDepth
      ? {
          label: hidden ? copy.anyway : b.state === "read" ? copy.again : copy.start,
          target: paths.lesson(rig, b.id, b.firstDepth),
        }
      : undefined;
}
export function peekModel(b: FlowBlock, layout: LaneLayout, rig: string) {
  const lane = layout.lanes.find((l) => l.id === b.laneId);
  const hidden = b.state === "hidden";
  const requires = new Set(b.requires);
  const buildsOn = layout.lanes.flatMap((l) =>
    l.blocks
      .filter((item) => requires.has(item.id))
      .map((item) => (item.state === "hidden" ? copy.unknown : item.title)),
  );
  const cta = blockAction(b, rig);
  return {
    chapter: lane?.title,
    title: hidden ? copy.hidden : b.title,
    status: blockStatus(b),
    tone: lane?.tone ?? "yellow",
    summary: hidden ? copy.hiddenSummary : b.summary,
    depths: b.depths.map(({ label, id, written }) => ({
      label,
      written,
      target: written ? paths.lesson(rig, b.id, id) : undefined,
    })),
    buildsOn,
    cta,
    message: cta ? undefined : copy.empty,
  };
}
