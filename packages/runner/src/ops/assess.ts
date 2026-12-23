import { type AssessArgs, assessArgsSchema, error, ROOT_FIELD } from "@learn-rig/contract";
import {
  cardsOutputSchema,
  collectCards,
  collectScenarios,
  scenariosOutputSchema,
} from "../assess/collect.js";
import { cardsGates, scenariosGates } from "../assess/gates.js";
import { type AssessTask, checkAssessArgs, planAssess } from "../assess/plan.js";
import { cardsPrompt, scenariosPrompt } from "../assess/prompt.js";
import { type AgentOpDefinition, NO_TOOL_CAPABILITIES } from "./types.js";

export const assessOp: AgentOpDefinition<AssessArgs> = {
  name: "assess",
  version: "1.2.0",
  mode: "agent",
  skill: "assess",
  argsSchema: assessArgsSchema,
  requiresApproved: true,
  capabilities: NO_TOOL_CAPABILITIES,
  exactWrites: true,
  outputSchemaFor: ({ what }) => (what === "cards" ? cardsOutputSchema : scenariosOutputSchema),
  checkArgs: checkAssessArgs,
  async planTasks(ctx) {
    return ctx.head === undefined ? [] : planAssess(ctx.head, ctx.args).tasks;
  },
  describePlan(ctx, tasks, budget) {
    const skipped = ctx.head === undefined ? [] : planAssess(ctx.head, ctx.args).skipped;
    const groups = new Map<string, string[]>();
    for (const { node, reason } of skipped) {
      const nodes = groups.get(reason) ?? [];
      nodes.push(node);
      groups.set(reason, nodes);
    }
    return [
      ...(tasks.length === 0 ? ["nothing to assess"] : []),
      `${tasks.length} tasks, at most $${(tasks.length * budget).toFixed(2)} at $${budget.toFixed(2)} per task`,
      ...[...groups].map(([reason, nodes]) => `  ${reason}: ${nodes.join(", ")}`),
    ];
  },
  async stage(ctx, task) {
    if (ctx.head === undefined) throw new Error("assess requires a committed rig");
    const data = task.data as AssessTask;
    if (data.what === "cards") return { files: {}, prompt: cardsPrompt(ctx.head, data) };
    const prompt = await scenariosPrompt(ctx.head, data, ctx.readHead, ctx.openSourceReaders);
    if (prompt !== undefined) return { files: {}, prompt };
    return {
      files: {},
      prompt: "",
      problem: error(
        "assess.context.too-large",
        `nodes/${data.node}/practice.yaml`,
        ROOT_FIELD,
        "the scenario prompt exceeds 1 MiB",
      ),
    };
  },
  collect(ctx, task, staging) {
    const data = task.data as AssessTask;
    return data.what === "cards"
      ? collectCards(ctx, data, staging)
      : collectScenarios(ctx, data, staging);
  },
  gates(ctx, task, rig) {
    const data = task.data as AssessTask;
    return data.what === "cards"
      ? cardsGates(rig, ctx.head, data)
      : scenariosGates(rig, ctx.head, data);
  },
};
