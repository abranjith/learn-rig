import { z } from "zod";
import { rigUuidSchema, ulidSchema } from "../ids.js";
import {
  approveArgsSchema,
  assessArgsSchema,
  authorArgsSchema,
  bridgeAddArgsSchema,
  nextArgsSchema,
  quizArgsSchema,
  refreshArgsSchema,
  reviewArgsSchema,
  reviseArgsSchema,
} from "../ops/args.js";
import { jobOriginSchema } from "../schemas/job-log.js";

export const JOB_OPS = [
  "author",
  "assess",
  "quiz",
  "refresh",
  "next",
  "review",
  "revise",
  "approve",
  "bridge-add",
  "revert",
] as const;
export const jobFlagsSchema = z.strictObject({
  model: z
    .string()
    .min(1)
    .max(200)
    .refine((text) => !text.startsWith("-") && !text.includes("\0"))
    .optional(),
  maxBudgetUsd: z.number().positive().optional(),
  concurrency: z.number().int().min(1).max(8).optional(),
  gitInit: z.boolean().optional(),
  dryRun: z.boolean().optional(),
});
export const terminalSizeSchema = z.strictObject({
  cols: z.number().int().min(20).max(500),
  rows: z.number().int().min(5).max(200),
});
const base = z.strictObject({
  rig: rigUuidSchema,
  flags: jobFlagsSchema.optional(),
  terminal: terminalSizeSchema.optional(),
});
const opArgs = <T extends z.ZodType, K extends (typeof JOB_OPS)[number]>(op: K, args: T) =>
  base.extend({ op: z.literal(op), args });

export const jobRequestSchema = z
  .discriminatedUnion("op", [
    opArgs("author", authorArgsSchema),
    opArgs("assess", assessArgsSchema),
    opArgs("quiz", quizArgsSchema),
    opArgs("refresh", refreshArgsSchema),
    opArgs("next", nextArgsSchema),
    opArgs("review", reviewArgsSchema),
    opArgs("revise", reviseArgsSchema),
    opArgs("approve", approveArgsSchema),
    opArgs("bridge-add", bridgeAddArgsSchema),
    opArgs("revert", z.strictObject({ job: ulidSchema })),
  ])
  .superRefine((request, ctx) => {
    for (const [key, value] of Object.entries(request.args)) {
      if (typeof value === "string" && value.includes("\0")) {
        ctx.addIssue({
          code: "custom",
          path: ["args", key],
          message: "must not contain a NUL character",
        });
      }
    }
  });

export const jobParamsSchema = z.strictObject({ id: ulidSchema });
export const jobListQuerySchema = z.strictObject({
  rig: rigUuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: ulidSchema.optional(),
});
const time = z.number().int();
export const jobProgressSchema = z.object({
  tasksStarted: z.number().int().nonnegative(),
  tasksEnded: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
});
export const jobSchema = z.object({
  id: ulidSchema,
  op: z.string(),
  opVersion: z.string().nullable(),
  origin: jobOriginSchema,
  rigUuid: rigUuidSchema.nullable(),
  rigId: z.string().nullable(),
  args: z.record(z.string(), z.unknown()),
  status: z.enum(["queued", "running", "succeeded", "failed", "cancelled", "interrupted"]),
  exitCode: z.number().int().nullable(),
  decision: z.enum(["pending", "kept", "reverted"]).nullable(),
  decidedAt: time.nullable(),
  revertJobId: ulidSchema.nullable(),
  startedAt: time.nullable(),
  endedAt: time.nullable(),
  createdAt: time,
  updatedAt: time,
  commits: z.array(z.object({ sha: z.string(), scope: z.string().nullable(), committedAt: time })),
  progress: jobProgressSchema.optional(),
});
export const jobListSchema = z.array(jobSchema);
export type Job = z.infer<typeof jobSchema>;
export type JobRequest = z.infer<typeof jobRequestSchema>;
export type JobFlags = z.infer<typeof jobFlagsSchema>;
