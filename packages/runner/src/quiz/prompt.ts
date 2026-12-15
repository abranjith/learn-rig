import { levelIndex, type QuizArgs, type Rig, splitFrontMatter } from "@learn-rig/contract";
import type { OpContext } from "../ops/types.js";

/** Includes both active and retired questions so a learner never gets the same prompt again. */
export function layerQuestions(rig: Rig | undefined, args: QuizArgs) {
  return (
    rig?.content
      .get(args.node)
      ?.practice.filter((item) => item.role === "follow_up" && item.level === args.level) ?? []
  );
}

export async function quizPrompt(ctx: OpContext<QuizArgs>): Promise<string> {
  const { args, head } = ctx;
  const depth = levelIndex(args.level);
  const level = depth === undefined ? undefined : head?.manifest.levels[depth];
  const file = `nodes/${args.node}/${args.level}.md`;
  const text = (await ctx.readHead(file)) ?? "";
  const questions = layerQuestions(head, args).map(({ id, tests, payload }) => ({
    id,
    tests,
    payload,
  }));
  return [
    `${head?.manifest.title}\nLearner: ${head?.manifest.learner.persona}`,
    `${args.level} ${level?.label}\n${level?.guidance}`,
    splitFrontMatter(text).body,
    `Existing questions (including retired):\n${JSON.stringify(questions)}`,
    `Return exactly ${args.count} new questions as structured output. Use only this layer, name a beat in tests, and avoid repeating any of the existing questions.`,
  ].join("\n\n");
}
