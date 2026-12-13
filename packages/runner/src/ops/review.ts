import {
  type ReviewArgs,
  type Rig,
  reviewArgsSchema,
  setFrontMatterFields,
} from "@learn-rig/contract";
import type { DeterministicOpDefinition, OpContext, TaskPlan } from "./types.js";

/** The nodes a scope covers, in curriculum order; retired nodes are left out. */
function nodesInScope(rig: Rig | undefined, args: ReviewArgs): string[] {
  const out: string[] = [];
  for (const track of rig?.curriculum?.tracks ?? []) {
    if (args.track !== undefined && track.id !== args.track) {
      continue;
    }
    for (const node of track.nodes) {
      if (node.retired || (args.node !== undefined && node.id !== args.node)) {
        continue;
      }
      out.push(node.id);
    }
  }
  return out;
}

/** `rig`, `track:<id>` or `node:<id>`, with `/L<n>` when one level is chosen. */
export function reviewScope(args: ReviewArgs): string {
  const base =
    args.node !== undefined
      ? `node:${args.node}`
      : args.track !== undefined
        ? `track:${args.track}`
        : "rig";
  return args.level === undefined ? base : `${base}/${args.level}`;
}

/** The layer and overlay files a review would mark `reviewed`: drafts in scope. */
export function draftsInScope(rig: Rig | undefined, args: ReviewArgs): string[] {
  const level = args.level === undefined ? undefined : Number(args.level.slice(1));
  const files: string[] = [];
  for (const node of nodesInScope(rig, args)) {
    const content = rig?.content.get(node);
    for (const layer of content?.layers ?? []) {
      if (layer.meta?.status === "draft" && (level === undefined || layer.level === level)) {
        files.push(layer.file);
      }
    }
    // Overlays belong to no level: a review of one level leaves them alone.
    if (args.bridges && level === undefined) {
      for (const overlay of content?.overlays ?? []) {
        if (overlay.meta?.status === "draft") {
          files.push(overlay.file);
        }
      }
    }
  }
  return files;
}

/**
 * `rig review <rig> [scope]` (plan §5): marks the draft layers and overlays in a scope
 * `reviewed`, in one commit. Only the front matter changes; the body, and so every content
 * hash and every learner flag, stays as it was.
 */
export const reviewOp: DeterministicOpDefinition<ReviewArgs> = {
  name: "review",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: reviewArgsSchema,
  requiresApproved: true,
  checkArgs(args, rig) {
    const problems: string[] = [];
    const tracks = rig?.curriculum?.tracks ?? [];
    if (args.track !== undefined && !tracks.some((track) => track.id === args.track)) {
      problems.push(`the rig has no track "${args.track}"`);
    }
    if (
      args.node !== undefined &&
      !tracks.some((track) => track.nodes.some((node) => node.id === args.node))
    ) {
      problems.push(`the rig has no node "${args.node}"`);
    }
    return problems;
  },
  async planTasks(ctx: OpContext<ReviewArgs>): Promise<readonly TaskPlan[]> {
    return [
      { id: "review", scope: reviewScope(ctx.args), nodes: nodesInScope(ctx.head, ctx.args) },
    ];
  },
  async apply(ctx) {
    const writes: Record<string, string> = {};
    for (const file of draftsInScope(ctx.head, ctx.args)) {
      const text = await ctx.readHead(file);
      if (text !== undefined) {
        writes[file] = setFrontMatterFields(text, { status: "reviewed" });
      }
    }
    const count = Object.keys(writes).length;
    return {
      writes,
      message: `mark ${count} file${count === 1 ? "" : "s"} reviewed in ${reviewScope(ctx.args)}`,
    };
  },
  async describeDryRun(ctx) {
    const files = draftsInScope(ctx.head, ctx.args);
    return files.length === 0
      ? [`nothing to review in ${reviewScope(ctx.args)}`]
      : files.map((file) => `would mark ${file} reviewed`);
  },
};
