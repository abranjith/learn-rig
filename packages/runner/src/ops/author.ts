import { type AuthorArgs, authorArgsSchema, levelId, levelIndex } from "@learn-rig/contract";
import { collectAuthor } from "../author/collect.js";
import { authorGates } from "../author/gates.js";
import { type AuthorTaskData, planAuthor } from "../author/plan.js";
import { stageAuthor } from "../author/stage.js";
import type { AgentOpDefinition } from "./types.js";

export const authorOp: AgentOpDefinition<AuthorArgs> = {
  name: "author",
  version: "1.2.0",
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
    const nodes = tracks.flatMap((track) => track.nodes).filter(({ retired }) => !retired);
    const wanted = args.node === undefined ? (args.nodes ?? []) : [args.node];
    for (const id of new Set(wanted)) {
      const node = nodes.find((entry) => entry.id === id);
      if (node === undefined) {
        problems.push(`unknown or retired node "${id}"`);
      } else if (node.role === "boss") {
        problems.push("boss nodes get scenarios from rig assess");
      } else if (
        !args.bridgesOnly &&
        node.role === "concept" &&
        depth > 0 &&
        !rig.content.get(id)?.layers.some((layer) => layer.level === depth - 1)
      ) {
        problems.push(`write ${levelId(depth - 1)} first for ${id}`);
      }
    }
    return [...new Set(problems)];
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
    const scope =
      args.node ?? args.nodes?.join(", ") ?? args.tracks?.join(", ") ?? ctx.head.manifest.id;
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
