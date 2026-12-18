import { z } from "zod";
import { contentHashSchema, contentIdSchema, ulidSchema } from "../ids.js";

/**
 * Follow-up questions after a layer (FEAT-010). The answer and explanation of a question are only
 * sent once the learner has answered it; grading happens on the server.
 */
const optionIds = z
  .array(contentIdSchema)
  .min(1)
  .max(6)
  .refine((ids) => new Set(ids).size === ids.length, { message: "option ids must be unique" });

export const lastAnswerSchema = z.object({
  choice: z.array(contentIdSchema),
  correct: z.boolean(),
  correctIds: z.array(contentIdSchema),
  explanation: z.string(),
});

export const drawnQuestionSchema = z.object({
  itemId: contentIdSchema,
  bridgeId: contentIdSchema.nullable(),
  /** The version a report must quote: the layer, or the overlay entry of a bridge question. */
  contentHash: contentHashSchema,
  prompt: z.string(),
  options: z.array(z.object({ id: contentIdSchema, text: z.string() })),
  multiple: z.boolean(),
  status: z.enum(["unanswered", "answered", "flagged"]),
  last: lastAnswerSchema.nullable(),
});

const count = z.number().int().nonnegative();
export const REPLAY_SIZE_MAX = 50;
const position = count.positive().max(REPLAY_SIZE_MAX);
export const replayScoreSchema = z
  .object({ correct: count, total: position, at: z.number().int() })
  .refine((s) => s.correct <= s.total);
export type ReplayScore = z.infer<typeof replayScoreSchema>;
export const questionDrawSchema = z.object({
  personalBest: replayScoreSchema.nullable(),
  replayable: z.boolean(),
  items: z.array(drawnQuestionSchema),
  poolSize: count,
  unansweredCount: count,
  answeredCount: count,
  flaggedCount: count,
});

export const answerRequestSchema = z.strictObject({ itemId: contentIdSchema, choice: optionIds });

export const answerResultSchema = z.object({
  itemId: contentIdSchema,
  correct: z.boolean(),
  correctIds: z.array(contentIdSchema),
  explanation: z.string(),
  xpAwarded: z.number().int().nonnegative(),
  /** The question already had a correct answer, so this one earns no XP. */
  practice: z.boolean(),
  reviewItem: z.enum(["created", "exists"]),
});

export const resetResultSchema = z.object({ reset: z.boolean() });

export const layerReadRequestSchema = z.strictObject({ contentHash: contentHashSchema });
export const layerReadResultSchema = z.object({ recorded: z.boolean() });

export const generateQuestionsRequestSchema = z.strictObject({
  count: z.number().int().min(1).max(6).default(2),
});

export type DrawnQuestion = z.infer<typeof drawnQuestionSchema>;
export type QuestionDraw = z.infer<typeof questionDrawSchema>;
export type AnswerRequest = z.infer<typeof answerRequestSchema>;
export type AnswerResult = z.infer<typeof answerResultSchema>;

export const replayParamsSchema = z.object({ id: ulidSchema });
export const replayStartSchema = z.object({
  replayId: ulidSchema,
  previous: replayScoreSchema.nullable(),
  best: replayScoreSchema.nullable(),
  items: z
    .array(
      drawnQuestionSchema
        .omit({ status: true, last: true })
        .extend({ lastTime: z.enum(["correct", "incorrect"]).nullable() }),
    )
    .min(2)
    .max(REPLAY_SIZE_MAX),
});
export const replayAnswerRequestSchema = answerRequestSchema;
export const replayAnswerResultSchema = answerResultSchema
  .omit({ reviewItem: true })
  .extend({
    position,
    total: position,
    complete: z.boolean(),
    score: replayScoreSchema.nullable(),
    result: z.enum(["first", "new_best", "matched", "below"]).nullable(),
  })
  .refine(
    (r) =>
      r.position <= r.total &&
      r.complete === (r.position === r.total) &&
      r.complete === (r.score !== null) &&
      r.complete === (r.result !== null),
  );
export type ReplayStart = z.infer<typeof replayStartSchema>;
export type ReplayAnswerResult = z.infer<typeof replayAnswerResultSchema>;
