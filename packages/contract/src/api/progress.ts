import { z } from "zod";
import { contentHashSchema, contentIdSchema, rigUuidSchema, ulidSchema } from "../ids.js";
import { rigAvailabilitySchema } from "./rigs.js";

/** Learner progress, Today and review runs (FEAT-010). Every value is derived from the ledger. */
export const masteryStateSchema = z.enum(["unseen", "studied", "checked", "retained", "applied"]);
export const MASTERY_STATES = masteryStateSchema.options;

const count = z.number().int().nonnegative();
export const masteryCountsSchema = z.object({
  unseen: count,
  studied: count,
  checked: count,
  retained: count,
  applied: count,
});

export const rigMasterySchema = z.object({
  nodes: z.record(contentIdSchema, masteryStateSchema),
  counts: masteryCountsSchema,
});

export const progressSummarySchema = z.object({
  xp: count,
  level: z.number().int().positive(),
  levelStartXp: count,
  nextLevelXp: z.number().int().positive(),
  streak: z.object({
    days: count,
    best: count,
    todayDone: z.boolean(),
    atRisk: z.boolean(),
  }),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const todaySchema = z.object({
  localDay: day,
  summary: progressSummarySchema,
  due: z.object({
    total: count,
    newFlashcards: count,
    byRig: z.array(
      z.object({
        rigUuid: rigUuidSchema,
        rigId: z.string(),
        title: z.string(),
        due: count,
        newFlashcards: count,
      }),
    ),
  }),
  /** Due items skipped because their rig or item is unavailable. */
  unavailable: count,
  suggestions: z.array(
    z.object({
      rigUuid: rigUuidSchema,
      rigTitle: z.string(),
      nodeId: contentIdSchema,
      nodeTitle: z.string(),
      level: z.string(),
    }),
  ),
});

const cardBase = {
  rigUuid: rigUuidSchema,
  rigTitle: z.string(),
  itemId: contentIdSchema,
  nodeId: contentIdSchema,
  nodeTitle: z.string(),
  level: z.number().int().min(0).max(4).nullable(),
  contentHash: contentHashSchema,
};
export const reviewCardSchema = z.discriminatedUnion("kind", [
  z.object({
    ...cardBase,
    kind: z.literal("choice"),
    bridgeId: contentIdSchema.nullable(),
    prompt: z.string(),
    options: z.array(z.object({ id: contentIdSchema, text: z.string() })),
    multiple: z.boolean(),
  }),
  z.object({ ...cardBase, kind: z.literal("flashcard"), front: z.string(), back: z.string() }),
]);

export const RUN_SIZE_MAX = 50;
export const reviewRunRequestSchema = z.strictObject({
  limit: z.number().int().min(1).max(RUN_SIZE_MAX).optional(),
  rig: rigUuidSchema.optional(),
});
export const reviewRunSchema = z.object({ runId: ulidSchema, cards: z.array(reviewCardSchema) });
export const reviewRunParamsSchema = z.strictObject({ id: ulidSchema });

export const ratingSchema = z.number().int().min(1).max(4);
export const ratingRequestSchema = z.strictObject({
  rigUuid: rigUuidSchema,
  itemId: contentIdSchema,
  choice: z
    .array(contentIdSchema)
    .min(1)
    .max(6)
    .refine((ids) => new Set(ids).size === ids.length, { message: "option ids must be unique" })
    .optional(),
  rating: ratingSchema.optional(),
});
export const ratingResultSchema = z.object({
  rating: ratingSchema,
  correct: z.boolean().optional(),
  correctIds: z.array(contentIdSchema).optional(),
  explanation: z.string().optional(),
  dueAt: z.number().int(),
  xpAwarded: count,
});
export const runSummarySchema = z.object({
  runId: ulidSchema,
  rated: count,
  recalled: count,
  xpAwarded: count,
});

export const profileSchema = z.object({
  summary: progressSummarySchema,
  rigs: z.array(
    z.object({
      uuid: rigUuidSchema,
      humanId: z.string(),
      title: z.string(),
      availability: rigAvailabilitySchema,
      nodes: count,
      mastery: masteryCountsSchema,
      reviewItems: count,
    }),
  ),
});

export type MasteryStateValue = z.infer<typeof masteryStateSchema>;
export type MasteryCounts = z.infer<typeof masteryCountsSchema>;
export type RigMastery = z.infer<typeof rigMasterySchema>;
export type ProgressSummary = z.infer<typeof progressSummarySchema>;
export type Today = z.infer<typeof todaySchema>;
export type ReviewCard = z.infer<typeof reviewCardSchema>;
export type ReviewRun = z.infer<typeof reviewRunSchema>;
export type ReviewRunRequest = z.infer<typeof reviewRunRequestSchema>;
export type RatingRequest = z.infer<typeof ratingRequestSchema>;
export type RatingResult = z.infer<typeof ratingResultSchema>;
export type RunSummary = z.infer<typeof runSummarySchema>;
export type Profile = z.infer<typeof profileSchema>;
