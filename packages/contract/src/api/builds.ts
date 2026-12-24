import { z } from "zod";
import { buildReasonSchema, buildStateSchema, buildUnitSchema } from "../build/state.js";
import { contentIdSchema, rigUuidSchema, ulidSchema } from "../ids.js";
import { jobOriginSchema } from "../schemas/job-log.js";
import { timeLeftSchema } from "../status/time-left.js";
import { workActionSchema } from "../status/work.js";

/** A build as the app shows it (FEAT-027). */

const count = z.number().int().nonnegative();
const time = z.number().int();
const doneTotal = z.object({ done: count, total: count });

export const unwrittenReasonSchema = z.enum([
  "checks",
  "budget",
  "source",
  "earlier_lesson",
  "other",
]);
export type UnwrittenReason = z.infer<typeof unwrittenReasonSchema>;

/** At most this many unwritten lessons are listed; `unwrittenCount` has them all. */
export const MAX_UNWRITTEN = 20;

export const buildProgressSchema = z.object({
  part: z
    .object({
      id: contentIdSchema,
      title: z.string(),
      unit: buildUnitSchema,
      number: z.number().int().min(1),
      of: z.number().int().min(1),
      done: count,
      total: count,
    })
    .nullable(),
  /** Counted from the course as it is now, so a retry never changes a total. */
  lessons: doneTotal,
  challenges: doneTotal,
  now: z
    .object({
      action: workActionSchema,
      topic: z.string().nullable(),
      depth: z.string().nullable(),
      site: z.string().nullable(),
      others: count,
    })
    .nullable(),
  timeLeft: timeLeftSchema.nullable(),
  /** Lessons and challenges this build tried or skipped, and that are still not written. */
  unwritten: z
    .array(
      z.object({
        node: contentIdSchema,
        topic: z.string(),
        depth: z.string().nullable(),
        reason: unwrittenReasonSchema,
      }),
    )
    .max(MAX_UNWRITTEN),
  unwrittenCount: count,
  /** Whether a part is left that a build could still write. */
  unfinished: z.boolean(),
});
export type BuildProgress = z.infer<typeof buildProgressSchema>;

export const buildSummarySchema = z.object({
  id: ulidSchema,
  rig: rigUuidSchema,
  /** The course title. */
  title: z.string(),
  origin: jobOriginSchema,
  state: buildStateSchema,
  reason: buildReasonSchema.nullable(),
  /** Only while waiting for a known time. */
  continuesAt: time.nullable(),
  pauseAfterPart: z.boolean(),
  dismissed: z.boolean(),
  /** The newest build of this course. */
  latest: z.boolean(),
  startedAt: time.nullable(),
  endedAt: time.nullable(),
  /** When the server last reloaded the course. */
  contentAt: time.nullable(),
  /** Null unless this is the latest build and its course is available. */
  progress: buildProgressSchema.nullable(),
});
export type BuildSummary = z.infer<typeof buildSummarySchema>;
export const buildListSchema = z.array(buildSummarySchema);

export const pauseAfterPartRequestSchema = z.strictObject({ enabled: z.boolean() });

export const buildRequestArgsSchema = z.strictObject({
  approve: z.boolean().optional(),
  pauseAfterPart: z.boolean().optional(),
  maxTotalUsd: z.number().positive().optional(),
});
export type BuildRequestArgs = z.infer<typeof buildRequestArgsSchema>;
