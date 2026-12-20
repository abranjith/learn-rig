import { type QuizArgs, quizArgsSchema } from "@learn-rig/contract";
import { collectQuiz, quizOutputSchema } from "../quiz/collect.js";
import { quizGates } from "../quiz/gates.js";
import { checkQuizArgs, planQuiz } from "../quiz/plan.js";
import { quizPrompt } from "../quiz/prompt.js";
import { type AgentOpDefinition, NO_TOOL_CAPABILITIES } from "./types.js";

export const quizOp: AgentOpDefinition<QuizArgs> = {
  name: "quiz",
  version: "1.1.0",
  mode: "agent",
  skill: "quiz",
  argsSchema: quizArgsSchema,
  requiresApproved: true,
  capabilities: NO_TOOL_CAPABILITIES,
  defaultBudgetUsd: 0.25,
  exactWrites: true,
  outputSchema: quizOutputSchema,
  checkArgs: checkQuizArgs,
  async planTasks({ args }) {
    return [planQuiz(args)];
  },
  describePlan({ args }, _tasks, budget) {
    return [
      `${args.node} ${args.level}: ${args.count} new questions, at most $${budget.toFixed(2)}`,
    ];
  },
  async stage(ctx) {
    return { files: {}, prompt: await quizPrompt(ctx) };
  },
  collect(ctx, _task, staging) {
    return collectQuiz(ctx, staging);
  },
  gates(ctx, _task, rig) {
    return quizGates(rig, ctx.head, ctx.args);
  },
};
