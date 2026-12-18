import { z } from "zod";
import { contentHashSchema, contentIdSchema, ulidSchema } from "../ids.js";
import {
  answerSectionsSchema,
  followUpAnswersSchema,
  gradedDimensionSchema,
  gradedPropertySchema,
  gradeFailureSchema,
  gradeResultSchema,
} from "../schemas/grade.js";
import { masteryStateSchema } from "./progress.js";
import { rigRefSchema } from "./rigs.js";

/**
 * The Arena (FEAT-012): boss scenarios, the learner's attempts and their grades. Missed rubric
 * texts and the reference answer are left out until an attempt of the scenario is final (D7).
 * Times are epoch milliseconds, as in the jobs API.
 */
const time = z.number().int();
const count = z.number().int().nonnegative();
const points = z.number().int().nonnegative();

export const scenarioStatusSchema = z.enum([
  "grading",
  "passed",
  "in_progress",
  "not_passed",
  "new",
]);
export const attemptStateSchema = z.enum(["grading", "failed", "final", "awaiting_followup"]);
export const roundStatusSchema = z.enum(["pending", "grading", "graded", "failed"]);

export const arenaScenarioSchema = z.object({
  id: contentIdSchema,
  title: z.string(),
  maxScore: z.number().int().positive(),
  passPoints: z.number().int().positive(),
  status: scenarioStatusSchema,
  best: z.object({ score: points, maxScore: z.number().int().positive() }).optional(),
  attempts: count,
});

export const arenaTrackSchema = z.object({
  trackId: contentIdSchema,
  title: z.string(),
  boss: z.object({ nodeId: contentIdSchema, title: z.string(), mastery: masteryStateSchema }),
  scenarios: z.array(arenaScenarioSchema),
});

export const arenaSchema = z.object({
  mentor: z.object({ name: z.string(), voice: z.string() }),
  boss: z.object({ flavor: z.string(), noun: z.string().optional() }),
  tracks: z.array(arenaTrackSchema),
  /** A boss is passed when any of its scenarios passed. */
  counts: z.object({ bosses: count, passed: count }),
});

export const arenaRubricSchema = z.object({
  dimensions: z.array(
    z.object({
      id: contentIdSchema,
      label: z.string(),
      properties: z.array(
        z.object({ id: contentIdSchema, text: z.string(), points: z.number().int().positive() }),
      ),
    }),
  ),
  passPoints: z.number().int().positive(),
});

export const arenaAttemptSchema = z.object({
  id: z.number().int().positive(),
  state: attemptStateSchema,
  createdAt: time,
  score: points.optional(),
  maxScore: z.number().int().positive().optional(),
  passed: z.boolean().optional(),
  /** The attempt answered the scenario's current version. */
  current: z.boolean(),
});

export const scenarioDetailSchema = z.object({
  id: contentIdSchema,
  nodeId: contentIdSchema,
  trackId: contentIdSchema,
  title: z.string(),
  prompt: z.string(),
  template: z.array(z.object({ id: contentIdSchema, label: z.string(), guidance: z.string() })),
  dimensions: z.array(
    z.object({ id: contentIdSchema, label: z.string(), maxScore: z.number().int().positive() }),
  ),
  maxScore: z.number().int().positive(),
  passPoints: z.number().int().positive(),
  contentHash: contentHashSchema,
  retired: z.boolean(),
  revealed: z.boolean(),
  /** Only when `revealed`. */
  rubric: arenaRubricSchema.optional(),
  /** Only when `revealed`. */
  reference: z.string().optional(),
  attempts: z.array(arenaAttemptSchema),
});

/** A grade as the learner sees it: a missed property's text is `null` until revealed. */
export const filteredGradeSchema = z.object({
  ...gradeResultSchema.shape,
  dimensions: z
    .array(
      gradedDimensionSchema.extend({
        properties: z.array(gradedPropertySchema.extend({ text: z.string().nullable() })).min(1),
      }),
    )
    .min(1),
});

export const roundAnswerSchema = z.union([
  z.object({ sections: z.record(z.string(), z.string()) }),
  z.object({ answers: z.array(z.object({ question: z.number().int(), text: z.string() })) }),
]);

export const arenaRoundSchema = z.object({
  roundNo: z.union([z.literal(1), z.literal(2)]),
  status: roundStatusSchema,
  answer: roundAnswerSchema,
  jobId: ulidSchema.nullable(),
  grade: filteredGradeSchema.optional(),
  failure: gradeFailureSchema.optional(),
  /** This round earned the scenario's first-pass XP. */
  firstPass: z.boolean(),
  submittedAt: time,
  gradedAt: time.nullable(),
});

export const submissionSchema = z.object({
  id: z.number().int().positive(),
  scenarioId: contentIdSchema,
  nodeId: contentIdSchema,
  state: attemptStateSchema,
  current: z.boolean(),
  createdAt: time,
  finishedAt: time.nullable(),
  rounds: z.array(arenaRoundSchema),
  /** Only when revealed. */
  reference: z.string().optional(),
});

export const scenarioParamsSchema = z.strictObject({ rig: rigRefSchema, id: contentIdSchema });
export const submissionParamsSchema = z.strictObject({
  rig: rigRefSchema,
  id: z.coerce.number().int().positive(),
});
export const roundParamsSchema = submissionParamsSchema.extend({
  round: z.coerce.number().int().min(1).max(2),
});

export const submitAnswerRequestSchema = z.strictObject({ sections: answerSectionsSchema });
export const followUpRequestSchema = z.strictObject({ answers: followUpAnswersSchema });

/** The Arena's own error codes, beside the shared ones. */
export const ARENA_ERROR_CODES = [
  "grading_in_progress",
  "not_awaiting_followup",
  "scenario_changed",
  "scenario_retired",
  "not_failed",
] as const;

export type ScenarioStatusValue = z.infer<typeof scenarioStatusSchema>;
export type AttemptStateValue = z.infer<typeof attemptStateSchema>;
export type ArenaScenario = z.infer<typeof arenaScenarioSchema>;
export type ArenaTrack = z.infer<typeof arenaTrackSchema>;
export type Arena = z.infer<typeof arenaSchema>;
export type ArenaRubric = z.infer<typeof arenaRubricSchema>;
export type ArenaAttempt = z.infer<typeof arenaAttemptSchema>;
export type ScenarioDetail = z.infer<typeof scenarioDetailSchema>;
export type FilteredGradeResult = z.infer<typeof filteredGradeSchema>;
export type ArenaRound = z.infer<typeof arenaRoundSchema>;
export type Submission = z.infer<typeof submissionSchema>;
export type SubmitAnswerRequest = z.infer<typeof submitAnswerRequestSchema>;
export type FollowUpRequest = z.infer<typeof followUpRequestSchema>;
