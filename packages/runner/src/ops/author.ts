import { type AuthorArgs, authorArgsSchema, levelId, levelIndex } from "@learn-rig/contract";
import { collectAuthor } from "../author/collect.js";
import { authorGates } from "../author/gates.js";
import { type AuthorTaskData, planAuthor } from "../author/plan.js";
import { stageAuthor } from "../author/stage.js";
import type { AgentOpDefinition } from "./types.js";

export const authorOp: AgentOpDefinition<AuthorArgs> = {
  name: "author",
  version: "1.1.0",
  mode: "agent",
  skill: "author",
  argsSchema: authorArgsSchema,
  requiresApproved: true,
  capabilities: {
    files: { read: true, write: true },
    sources: true,
    webSearch: true,
    openWeb: false,
  },
  checkArgs(args, rig) {
    if (rig === undefined) return [];
    const depth = levelIndex(args.level);
    if (depth === undefined || rig.manifest.levels[depth] === undefined) {
      return [`level ${args.level} is not declared in rig.yaml`];
    }
    const tracks = (rig.curriculum?.tracks ?? []).filter((track) => !track.retired);
    const problems = (args.tracks ?? [])
      .filter((id) => !tracks.some((track) => track.id === id))
      .map((id) => `unknown or retired track "${id}"`);
    if (args.node === undefined) return problems;
    const node = tracks
      .flatMap((track) => track.nodes)
      .find((entry) => !entry.retired && entry.id === args.node);
    if (node === undefined) return [`unknown or retired node "${args.node}"`];
    if (node.role === "boss") return ["boss nodes get scenarios from rig assess"];
    if (
      !args.bridgesOnly &&
      node.role === "concept" &&
      depth > 0 &&
      !rig.content.get(node.id)?.layers.some((layer) => layer.level === depth - 1)
    ) {
      return [`write ${levelId(depth - 1)} first for ${node.id}`];
    }
    return problems;
  },
  async planTasks(ctx) {
    return ctx.head === undefined ? [] : planAuthor(ctx.head, ctx.args).tasks;
  },
  describePlan(ctx, tasks, budget) {
    if (ctx.head === undefined) return [];
    const { skipped } = planAuthor(ctx.head, ctx.args);
    const groups = new Map<string, string[]>();
    for (const { node, reason } of skipped) {
      const group = groups.get(reason) ?? [];
      group.push(node);
      groups.set(reason, group);
    }
    const { args } = ctx;
    const scope = args.node ?? args.tracks?.join(", ") ?? ctx.head.manifest.id;
    const reviewed = tasks.filter((task) => {
      const data = task.data as AuthorTaskData;
      return (
        data.writeLayer &&
        ctx.head?.content
          .get(data.node)
          ?.layers.some(
            (layer) => layer.level === levelIndex(data.level) && layer.meta?.status === "reviewed",
          )
      );
    }).length;
    return [
      ...(tasks.length === 0 ? [`nothing to author in ${scope} at ${args.level}`] : []),
      `${tasks.length} tasks, at most $${(tasks.length * budget).toFixed(2)} at $${budget.toFixed(2)} per task`,
      ...(reviewed === 0
        ? []
        : [
            reviewed === 1
              ? "1 reviewed layer goes back to draft"
              : `${reviewed} reviewed layers go back to draft`,
          ]),
      ...[...groups].map(([reason, nodes]) => `  ${reason}: ${nodes.join(", ")}`),
    ];
  },
  stage: stageAuthor,
  collect(ctx, task, staging) {
    return collectAuthor(ctx, task, staging, authorOp);
  },
  gates(ctx, task, rig) {
    const data = task.data as AuthorTaskData;
    const bridges = ctx.head?.manifest.bridges.map(({ id }) => id) ?? [];
    return authorGates(rig, data, bridges);
  },
};
