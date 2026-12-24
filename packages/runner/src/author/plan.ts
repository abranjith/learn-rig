import {
  type AuthorArgs,
  type CurriculumNode,
  expectedLayer,
  expectsOverlay,
  levelId,
  levelIndex,
  MAX_CONTENT_ID_LENGTH,
  type NodeContent,
  type Rig,
} from "@learn-rig/contract";
import type { TaskPlan } from "../ops/types.js";

/** The refresh pool can keep valid questions previously appended by quiz. */
export function authorQuestionLimit(content: NodeContent | undefined, level: string): number {
  const existing =
    content?.practice.filter(
      (item) =>
        !item.retired &&
        item.role === "follow_up" &&
        item.level === level &&
        item.bridge === undefined,
    ).length ?? 0;
  return Math.max(6, existing);
}

export interface AuthorUnit {
  readonly level: string;
  readonly writeLayer: boolean;
  readonly bridges: readonly { id: string; writeOverlay: boolean }[];
}

export interface AuthorTaskData extends AuthorUnit {
  readonly node: string;
}

export interface AuthorTask extends TaskPlan {
  readonly data: AuthorTaskData;
}

export interface AuthorPlan {
  readonly tasks: readonly AuthorTask[];
  readonly skipped: readonly { node: string; reason: string; code: string }[];
}

function planBridges(
  rig: Rig,
  node: CurriculumNode,
  content: NodeContent | undefined,
  args: AuthorArgs,
  writeLayer: boolean,
): AuthorTaskData["bridges"] {
  if (!(writeLayer ? node.role === "concept" : expectsOverlay(node, content))) return [];
  const bridges = rig.manifest.bridges.map(({ id }) => ({
    id,
    writeOverlay:
      (args.bridgesOnly && args.regenerate) ||
      !content?.overlays.some((overlay) => overlay.bridge === id),
  }));
  return bridges.filter(
    ({ id, writeOverlay }) =>
      writeOverlay ||
      !content?.practice.some(
        (item) =>
          item.role === "follow_up" &&
          item.bridge === id &&
          item.level === args.level &&
          !item.retired,
      ),
  );
}

export function planAuthor(rig: Rig, args: AuthorArgs): AuthorPlan {
  const tasks: AuthorTask[] = [];
  const skipped: { node: string; reason: string; code: string }[] = [];
  const depth = levelIndex(args.level);
  if (depth === undefined || depth >= rig.manifest.levels.length) return { tasks, skipped };
  const chosen = args.node === undefined ? args.nodes : [args.node];
  for (const track of rig.curriculum?.tracks ?? []) {
    if (track.retired || (args.tracks !== undefined && !args.tracks.includes(track.id))) continue;
    for (const node of track.nodes) {
      if (node.retired || chosen?.includes(node.id) === false) continue;
      const content = rig.content.get(node.id);
      const layers = content?.layers ?? [];
      const existing = layers.some((layer) => layer.level === depth);
      const writeLayer = !args.bridgesOnly;
      const bridges = planBridges(rig, node, content, args, writeLayer);
      const skip = (reason: string, code = "not_applicable") =>
        skipped.push({ node: node.id, reason, code });
      if (!expectedLayer(node, args.level)) {
        skip("no layer at this level");
      } else if (args.bridgesOnly && node.role !== "concept") {
        skip("bridge overlays apply to concept nodes");
      } else if (args.bridgesOnly && !existing) {
        skip(`write ${args.level} first`, "needs_lessons");
      } else if (args.bridgesOnly && bridges.length === 0) {
        skip(rig.manifest.bridges.length === 0 ? "no bridges declared" : "bridges already written");
      } else if (writeLayer && existing && !args.regenerate) {
        skip("already written; pass --regenerate to rewrite it", "complete");
      } else if (writeLayer && depth > 0 && !layers.some((layer) => layer.level === depth - 1)) {
        skip(`write ${levelId(depth - 1)} first`, "needs_lessons");
      } else if (args.limit !== undefined && tasks.length >= args.limit) {
        skip("task limit reached", "limit");
      } else {
        const prefix = writeLayer ? "author" : "bridges";
        const suffix = args.level.toLowerCase();
        let id = `${prefix}-${node.id}-${suffix}`;
        if (id.length > MAX_CONTENT_ID_LENGTH) {
          // Long node ids still need a distinct, valid job-log task id.
          id = `long-${prefix}-${tasks.length + 1}-${suffix}`;
        }
        tasks.push({
          id,
          scope: `node:${node.id}/${args.level}${writeLayer ? "" : "/bridges"}`,
          nodes: [node.id],
          data: { node: node.id, level: args.level, writeLayer, bridges },
        });
      }
    }
  }
  return { tasks, skipped };
}
