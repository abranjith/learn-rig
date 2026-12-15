import { contentIdSchema, scenarioPayloadSchema } from "@learn-rig/contract";
import { z } from "zod";
import type { OpContext, StagingResult, TaskOutput } from "../ops/types.js";
import { appendTaskPractice } from "../practice/append.js";
import { parseStructured } from "../practice/structured.js";
import type { CardsTask, ScenariosTask } from "./plan.js";

export const cardsOutputSchema = z.strictObject({
  cards: z.array(
    z.strictObject({
      from: contentIdSchema,
      front: z.string().min(1).max(500),
      back: z.string().min(1).max(1000),
    }),
  ),
});

export const scenariosOutputSchema = z.strictObject({
  scenarios: z.array(z.strictObject({ id: z.string(), payload: scenarioPayloadSchema })),
});

export async function collectScenarios(
  ctx: OpContext,
  task: ScenariosTask,
  staging: StagingResult,
): Promise<TaskOutput> {
  const file = `nodes/${task.node}/practice.yaml`;
  const parsed = parseStructured(
    staging.output,
    scenariosOutputSchema,
    file,
    "assess.scenarios.output",
  );
  if ("diagnostics" in parsed)
    return { writes: {}, message: "invalid scenarios output", diagnostics: parsed.diagnostics };
  const items = parsed.value.scenarios.map((scenario) => ({
    ...scenario,
    kind: "scenario",
    role: "scenario" as const,
  }));
  return appendTaskPractice(ctx, staging, file, items, `${task.node}: ${items.length} scenarios`);
}

export async function collectCards(
  ctx: OpContext,
  task: CardsTask,
  staging: StagingResult,
): Promise<TaskOutput> {
  const file = `nodes/${task.node}/practice.yaml`;
  const parsed = parseStructured(staging.output, cardsOutputSchema, file, "assess.cards.output");
  if ("diagnostics" in parsed)
    return { writes: {}, message: "invalid cards output", diagnostics: parsed.diagnostics };
  const levels = new Map<string, string[]>();
  const occurrences = new Map<string, number>();
  for (const { id, level } of task.rows) {
    const rowLevels = levels.get(id) ?? [];
    rowLevels.push(level);
    levels.set(id, rowLevels);
  }
  const items = parsed.value.cards.map(({ from, front, back }) => {
    const occurrence = occurrences.get(from) ?? 0;
    occurrences.set(from, occurrence + 1);
    const rowLevels = levels.get(from);
    const level = rowLevels?.[occurrence] ?? rowLevels?.at(-1);
    return {
      id: `card-${from}`,
      kind: "flashcard",
      role: "flashcard" as const,
      from,
      ...(level === undefined ? {} : { level }),
      payload: { front, back },
    };
  });
  return appendTaskPractice(ctx, staging, file, items, `${task.node}: ${items.length} cards`);
}
