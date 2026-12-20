import { z } from "zod";
import { contentHashSchema, contentIdSchema, rigUuidSchema, ulidSchema } from "../ids.js";
import { replayScoreSchema } from "./practice.js";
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

export const collectionTierSchema = z.enum(["none", "bronze", "silver", "gold", "foil"]);
export type CollectionTier = z.infer<typeof collectionTierSchema>;
export const tierCountsSchema = z.object({
  none: count,
  bronze: count,
  silver: count,
  gold: count,
  foil: count,
});
export type TierCounts = z.infer<typeof tierCountsSchema>;
export function tierForMastery(state: MasteryStateValue): CollectionTier {
  return (
    {
      unseen: "none",
      studied: "bronze",
      checked: "silver",
      retained: "gold",
      applied: "foil",
    } as const
  )[state];
}
export const rigMasterySchema = z.object({
  revealed: z.record(contentIdSchema, z.boolean()),
  tiers: z.record(contentIdSchema, collectionTierSchema),
  tierCounts: tierCountsSchema,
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
    freezes: z.object({ held: count, max: count }).refine((f) => f.held <= f.max),
    covered: z.array(z.iso.date()).max(7),
  }),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const questKindSchema = z.enum([
  "read",
  "correct",
  "layers",
  "review_run",
  "recall",
  "combo",
]);
const rewardSchema = z.object({
  key: z
    .string()
    .max(64)
    .regex(/^[a-z_]+:\d+$/),
  kind: questKindSchema,
  target: count.positive(),
  xp: count,
});
export const questSchema = rewardSchema.extend({ progress: count, done: z.boolean() });
export type Quest = z.infer<typeof questSchema>;
export const todaySchema = z.object({
  quests: z.union([z.array(questSchema).length(3), z.array(questSchema).length(0)]),
  localDay: day,
  run: z.object({ cards: count, minutes: count }),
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
  combo: count.min(1).max(3),
  hits: count,
  xpAwarded: count,
});
export const runSummarySchema = z.object({
  questsCompleted: z.array(rewardSchema),
  bestCombo: count.min(1).max(3),
  longestHits: count,
  comboBonusXp: count,
  durationMs: count,
  byRig: z.array(
    z.object({ rigUuid: rigUuidSchema, rigTitle: z.string(), rated: count, recalled: count }),
  ),
  runId: ulidSchema,
  rated: count,
  recalled: count,
  xpAwarded: count,
});

export const recentBestSchema = z.object({
  rigUuid: rigUuidSchema,
  nodeId: contentIdSchema,
  nodeTitle: z.string(),
  depth: count,
  best: replayScoreSchema,
  last: replayScoreSchema,
});
export type RecentBest = z.infer<typeof recentBestSchema>;
export const profileSchema = z.object({
  recentBests: z.array(recentBestSchema).max(3),
  summary: progressSummarySchema,
  rigs: z.array(
    z.object({
      uuid: rigUuidSchema,
      humanId: z.string(),
      title: z.string(),
      availability: rigAvailabilitySchema,
      nodes: count,
      mastery: masteryCountsSchema,
      collection: tierCountsSchema,
      reviewItems: count,
      challenges: z.object({ total: count, won: count }).refine((c) => c.won <= c.total),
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
