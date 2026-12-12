import { z } from "zod";
import { contentIdSchema } from "../ids.js";
import type { PracticeKind } from "./types.js";

export const choicePayloadSchema = z.strictObject({
  prompt: z.string().min(1),
  options: z
    .array(z.strictObject({ id: contentIdSchema, text: z.string().min(1) }))
    .min(2)
    .max(6),
  answer: z.array(contentIdSchema).min(1),
  explanation: z.string().min(1),
});
export type ChoicePayload = z.infer<typeof choicePayloadSchema>;

export const choiceKind: PracticeKind = {
  id: "choice",
  version: "1.0.0",
  category: "practice",
  core: true,
  reviewable: true,
  payload: choicePayloadSchema,
  guidance:
    "A multiple-choice question: a `prompt`, 2 to 6 `options` with ids, the correct option ids in `answer` (one or more) and an `explanation` shown after answering. Follow-up questions use this kind and name the beat they test in `tests`.",
};

/** Deterministic grader: the chosen option ids must equal the answer set exactly. */
export function gradeChoice(
  payload: ChoicePayload,
  chosen: readonly string[],
): { correct: boolean } {
  const answer = new Set(payload.answer);
  const picked = new Set(chosen);
  const correct = answer.size === picked.size && [...picked].every((id) => answer.has(id));
  return { correct };
}

export const flashcardPayloadSchema = z.strictObject({
  front: z.string().min(1),
  back: z.string().min(1),
});
export type FlashcardPayload = z.infer<typeof flashcardPayloadSchema>;

export const flashcardKind: PracticeKind = {
  id: "flashcard",
  version: "1.0.0",
  category: "practice",
  core: false,
  reviewable: true,
  payload: flashcardPayloadSchema,
  guidance:
    "A recall card with a `front` and a `back`. Cards made from a cheat-sheet row name it in `from`. Cards join the same review queue as follow-up questions.",
};

export const scenarioPayloadSchema = z.strictObject({
  title: z.string().min(1).max(200),
  prompt: z.string().min(1),
  template: z
    .array(
      z.strictObject({
        id: contentIdSchema,
        label: z.string().min(1).max(200),
        guidance: z.string().min(1),
      }),
    )
    .min(1),
  rubric: z.strictObject({
    dimensions: z
      .array(
        z.strictObject({
          id: contentIdSchema,
          label: z.string().min(1).max(200),
          properties: z
            .array(
              z.strictObject({
                id: contentIdSchema,
                text: z.string().min(1),
                points: z.number().int().positive(),
              }),
            )
            .min(1),
        }),
      )
      .min(1),
    passPoints: z.number().int().positive(),
  }),
  reference: z.string().min(1),
});
export type ScenarioPayload = z.infer<typeof scenarioPayloadSchema>;

export const scenarioKind: PracticeKind = {
  id: "scenario",
  version: "1.0.0",
  category: "practice",
  core: false,
  reviewable: false,
  payload: scenarioPayloadSchema,
  guidance:
    "A boss scenario on a track's boss node: a `title`, a `prompt`, an answer `template` of sections, a property-checklist `rubric` (dimensions of properties worth points, and the `passPoints` needed) and one valid `reference` answer. Graded by the mentor, not deterministically.",
};
