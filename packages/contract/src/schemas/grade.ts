import { z } from "zod";
import { contentHashSchema, contentIdSchema } from "../ids.js";

/**
 * Grading a boss scenario (FEAT-012): the files `rig grade` reads, the structured output the
 * agent returns, and the result the runner builds from it. Browser-safe.
 */

/** Limits of an answer (FEAT-012 §2). */
export const MAX_SECTION_CHARS = 6000;
export const MAX_ANSWER_CHARS = 20000;
export const MAX_FOLLOW_UP_ANSWER_CHARS = 3000;
export const MAX_QUOTE_CHARS = 300;
export const MIN_GRADE_FOLLOW_UPS = 2;
export const MAX_GRADE_FOLLOW_UPS = 3;

/** Why a round could not be graded. */
export const gradeFailureCodeSchema = z.enum([
  "scenario_changed",
  "agent_failed",
  "usage_limited",
  "auth_required",
  "agent_unavailable",
  "invalid_output",
  "interrupted",
  "rig_unavailable",
  /** The submission, the follow-up file or the arguments do not fit the scenario. */
  "invalid_input",
]);
export type GradeFailureCode = z.infer<typeof gradeFailureCodeSchema>;

export const gradeFailureSchema = z.strictObject({
  code: gradeFailureCodeSchema,
  message: z.string().min(1).max(2000),
  resetsAt: z.string().min(1).max(64).optional(),
});
export type GradeFailure = z.infer<typeof gradeFailureSchema>;

const isBlank = (text: string) => text.trim() === "";

/** The round-1 answer: one text per template section (keys checked against the scenario). */
export const answerSectionsSchema = z
  .record(contentIdSchema, z.string().max(MAX_SECTION_CHARS))
  .superRefine((sections, ctx) => {
    const texts = Object.values(sections);
    const total = texts.reduce((sum, text) => sum + text.length, 0);
    if (total > MAX_ANSWER_CHARS) {
      ctx.addIssue({
        code: "custom",
        message: `the answer has ${total} characters; the limit is ${MAX_ANSWER_CHARS}`,
      });
    }
    if (texts.every(isBlank)) {
      ctx.addIssue({ code: "custom", message: "write at least one section" });
    }
  });

export const gradeSubmissionFileSchema = z.strictObject({ sections: answerSectionsSchema });
export type GradeSubmissionFile = z.infer<typeof gradeSubmissionFileSchema>;

const followUpNumber = z.number().int().min(1).max(MAX_GRADE_FOLLOW_UPS);

/** Round-2 answers to the round-1 follow-up questions. */
export const followUpAnswersSchema = z
  .array(
    z.strictObject({
      question: followUpNumber,
      text: z.string().max(MAX_FOLLOW_UP_ANSWER_CHARS),
    }),
  )
  .min(1)
  .max(MAX_GRADE_FOLLOW_UPS)
  .superRefine((answers, ctx) => {
    const seen = new Set<number>();
    for (const [index, answer] of answers.entries()) {
      if (seen.has(answer.question)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "question"],
          message: `question ${answer.question} is answered twice`,
        });
      }
      seen.add(answer.question);
    }
    if (answers.every((answer) => isBlank(answer.text))) {
      ctx.addIssue({ code: "custom", message: "answer at least one follow-up question" });
    }
  });
export type FollowUpAnswers = z.infer<typeof followUpAnswersSchema>;

/** One quote the grader gives as evidence: from an answer section or a follow-up answer. */
export const gradeEvidenceSchema = z.strictObject({
  section: contentIdSchema.optional(),
  followUp: followUpNumber.optional(),
  quote: z.string().min(1).max(MAX_QUOTE_CHARS),
});
export type GradeEvidence = z.infer<typeof gradeEvidenceSchema>;

export const gradeGapSchema = z.strictObject({
  section: contentIdSchema,
  properties: z.array(contentIdSchema).min(1),
  text: z.string().min(1).max(600),
});

/** The structured output the agent returns (exported as JSON Schema for the run). */
export const gradeAgentOutputSchema = z.strictObject({
  properties: z.array(
    z.strictObject({
      id: contentIdSchema,
      met: z.boolean(),
      evidence: z.array(gradeEvidenceSchema).max(3),
    }),
  ),
  gaps: z.array(gradeGapSchema).max(10),
  summary: z.string().min(1).max(1500),
  followUps: z
    .array(
      z.strictObject({
        question: z.string().min(1).max(500),
        section: contentIdSchema.optional(),
        properties: z.array(contentIdSchema).min(1),
      }),
    )
    .max(MAX_GRADE_FOLLOW_UPS),
});
export type GradeAgentOutput = z.infer<typeof gradeAgentOutputSchema>;

export const gradedPropertySchema = z.strictObject({
  id: contentIdSchema,
  text: z.string().min(1),
  points: z.number().int().positive(),
  met: z.boolean(),
  /** Met in round 1 and not judged again in round 2. */
  carried: z.boolean(),
  evidence: z.array(gradeEvidenceSchema),
});
export type GradedProperty = z.infer<typeof gradedPropertySchema>;

export const gradedDimensionSchema = z.strictObject({
  id: contentIdSchema,
  label: z.string().min(1),
  score: z.number().int().nonnegative(),
  maxScore: z.number().int().positive(),
  properties: z.array(gradedPropertySchema).min(1),
});
export type GradedDimension = z.infer<typeof gradedDimensionSchema>;

export const gradeFollowUpSchema = z.strictObject({
  n: followUpNumber,
  question: z.string().min(1).max(500),
  section: contentIdSchema.optional(),
  properties: z.array(contentIdSchema).min(1),
});
export type GradeFollowUp = z.infer<typeof gradeFollowUpSchema>;

/** What `rig grade` writes and the server stores in `scenario_round.grade` (version 1). */
export const gradeResultSchema = z
  .strictObject({
    version: z.literal(1),
    scenario: z.strictObject({ id: contentIdSchema, contentHash: contentHashSchema }),
    round: z.union([z.literal(1), z.literal(2)]),
    dimensions: z.array(gradedDimensionSchema).min(1),
    score: z.number().int().nonnegative(),
    maxScore: z.number().int().positive(),
    passPoints: z.number().int().positive(),
    passed: z.boolean(),
    summary: z.string().min(1).max(1500),
    gaps: z.array(gradeGapSchema).max(10),
    followUps: z.array(gradeFollowUpSchema).max(MAX_GRADE_FOLLOW_UPS),
    grader: z.strictObject({
      opVersion: z.string().min(1).max(32),
      agent: z.string().min(1).max(64),
      agentVersion: z.string().min(1).max(64),
      model: z.string().min(1).max(200),
    }),
  })
  .superRefine((result, ctx) => {
    let total = 0;
    let max = 0;
    for (const [index, dimension] of result.dimensions.entries()) {
      const met = dimension.properties
        .filter((property) => property.met)
        .reduce((sum, property) => sum + property.points, 0);
      const all = dimension.properties.reduce((sum, property) => sum + property.points, 0);
      if (dimension.score !== met || dimension.maxScore !== all) {
        ctx.addIssue({
          code: "custom",
          path: ["dimensions", index, "score"],
          message: "a dimension's score must equal the points of its met properties",
        });
      }
      total += dimension.score;
      max += dimension.maxScore;
    }
    if (result.score !== total || result.maxScore !== max) {
      ctx.addIssue({
        code: "custom",
        path: ["score"],
        message: "the score must equal the sum of the dimension scores",
      });
    }
    if (result.passed !== result.score >= result.passPoints) {
      ctx.addIssue({
        code: "custom",
        path: ["passed"],
        message: "passed must equal score >= passPoints",
      });
    }
    if (result.round === 2 && result.followUps.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["followUps"],
        message: "round 2 has no follow-up questions",
      });
    }
  });
export type GradeResult = z.infer<typeof gradeResultSchema>;

/** The `--followup` file: the round-1 grade and the learner's answers to its questions. */
export const gradeFollowUpFileSchema = z.strictObject({
  round1: gradeResultSchema,
  answers: followUpAnswersSchema,
});
export type GradeFollowUpFile = z.infer<typeof gradeFollowUpFileSchema>;

/** The `--out` file: a grade, or why there is none. */
export const gradeOutcomeSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), result: gradeResultSchema }),
  z.strictObject({ ok: z.literal(false), error: gradeFailureSchema }),
]);
export type GradeOutcome = z.infer<typeof gradeOutcomeSchema>;
