import {
  type Diagnostic,
  error,
  normalizeText,
  type QuizArgs,
  type Rig,
} from "@learn-rig/contract";
import { layerQuestions } from "./prompt.js";

export function quizGates(rig: Rig, head: Rig | undefined, args: QuizArgs): Diagnostic[] {
  const file = `nodes/${args.node}/practice.yaml`;
  const before = layerQuestions(head, args);
  const ids = new Set(before.map(({ id }) => id));
  const hashes = new Set(before.map(({ contentHash }) => contentHash));
  const promptOf = (payload: Record<string, unknown>) =>
    normalizeText(String(payload.prompt ?? "")).toLowerCase();
  const prompts = new Set(before.map(({ payload }) => promptOf(payload)));
  const added = layerQuestions(rig, args).filter(({ id }) => !ids.has(id));
  const diagnostics: Diagnostic[] = [];
  if (added.length !== args.count) {
    diagnostics.push(
      error(
        "quiz.count",
        file,
        "items",
        `expected ${args.count} new questions, got ${added.length}`,
      ),
    );
  }
  for (const { payload, contentHash, index } of added) {
    const prompt = promptOf(payload);
    if (prompts.has(prompt) || hashes.has(contentHash)) {
      diagnostics.push(
        error(
          "quiz.duplicate",
          file,
          `items[${index}].payload.prompt`,
          "write a question with a distinct prompt",
        ),
      );
    }
    prompts.add(prompt);
    hashes.add(contentHash);
  }
  return diagnostics;
}
