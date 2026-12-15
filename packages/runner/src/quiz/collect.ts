import { choicePayloadSchema, contentIdSchema, type QuizArgs } from "@learn-rig/contract";
import { z } from "zod";
import type { OpContext, StagingResult, TaskOutput } from "../ops/types.js";
import { appendTaskPractice } from "../practice/append.js";
import { parseStructured } from "../practice/structured.js";

export const quizOutputSchema = z.strictObject({
  questions: z.array(
    z.strictObject({ id: z.string(), tests: contentIdSchema, payload: choicePayloadSchema }),
  ),
});

export async function collectQuiz(
  ctx: OpContext<QuizArgs>,
  staging: StagingResult,
): Promise<TaskOutput> {
  const { node, level } = ctx.args;
  const file = `nodes/${node}/practice.yaml`;
  const parsed = parseStructured(staging.output, quizOutputSchema, file, "quiz.output");
  if ("diagnostics" in parsed)
    return { writes: {}, message: "invalid quiz output", diagnostics: parsed.diagnostics };
  const items = parsed.value.questions.map((question) => ({
    ...question,
    kind: "choice",
    role: "follow_up" as const,
    level,
  }));
  return appendTaskPractice(
    ctx,
    staging,
    file,
    items,
    `${node} ${level}: ${items.length} new questions`,
  );
}
