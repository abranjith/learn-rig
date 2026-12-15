import { levelId, type Rig } from "@learn-rig/contract";
import type { AuthorUnit } from "../author/plan.js";
import { scopedTaskId } from "../ids/slug.js";
import type { TaskPlan } from "../ops/types.js";
import type { AffectedNode } from "./affected.js";

export interface RefreshTaskData {
  readonly node: string;
  readonly units: readonly AuthorUnit[];
  readonly stale: readonly string[];
}

export function planRefresh(
  rig: Rig,
  affected: readonly AffectedNode[],
  limit?: number,
): TaskPlan[] {
  return affected.slice(0, limit).map(({ node, levels, overlays, because }, index) => {
    const layerLevels = (rig.content.get(node)?.layers ?? []).map((layer) => levelId(layer.level));
    const allLevels =
      overlays.length === 0 ? levels : [...new Set([...levels, ...layerLevels])].sort();
    const units = allLevels.map((level, index) => ({
      level,
      writeLayer: levels.includes(level),
      bridges: overlays.map((id) => ({ id, writeOverlay: index === 0 })),
    }));
    const data: RefreshTaskData = { node, units, stale: because };
    return {
      id: scopedTaskId("refresh", node, index + 1),
      scope: `node:${node}/refresh`,
      nodes: [node],
      data,
    };
  });
}
