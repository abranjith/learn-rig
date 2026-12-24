import { z } from "zod";
import { rigUuidSchema, ulidSchema } from "../ids.js";
import {
  approveArgsSchema,
  assessArgsSchema,
  authorArgsSchema,
  bridgeAddArgsSchema,
  nextArgsSchema,
  planEditRequestSchema,
  quizArgsSchema,
  refreshArgsSchema,
  researchRequestSchema,
  reviewArgsSchema,
  reviseRequestSchema,
} from "../ops/args.js";
import { commitIdSchema, jobOriginSchema } from "../schemas/job-log.js";
import { buildRequestArgsSchema, buildSummarySchema } from "./builds.js";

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
  "plan-edit",
  "research",
  "revert",
  "build",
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

/** Where a value holds a NUL character, at any depth: no command line can carry one. */
function nulPaths(value: unknown, path: (string | number)[]): (string | number)[][] {
  if (typeof value === "string") return value.includes("\0") ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((item, index) => nulPaths(item, [...path, index]));
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) => nulPaths(item, [...path, key]));
}

export const jobRequestSchema = z
  .discriminatedUnion("op", [
    opArgs("author", authorArgsSchema),
    opArgs("assess", assessArgsSchema),
    opArgs("quiz", quizArgsSchema),
    opArgs("refresh", refreshArgsSchema),
    opArgs("next", nextArgsSchema),
    opArgs("review", reviewArgsSchema),
    opArgs("revise", reviseRequestSchema),
    opArgs("approve", approveArgsSchema),
    opArgs("bridge-add", bridgeAddArgsSchema),
    opArgs("plan-edit", planEditRequestSchema),
    opArgs("research", researchRequestSchema),
    opArgs("revert", z.strictObject({ job: ulidSchema })),
    // `gitInit` is the learner's consent; a build takes no other flag.
    opArgs("build", buildRequestArgsSchema).extend({
      flags: z.strictObject({ gitInit: z.literal(true).optional() }).optional(),
    }),
  ])
  .superRefine((request, ctx) => {
    for (const path of nulPaths(request.args, ["args"])) {
      ctx.addIssue({ code: "custom", path, message: "must not contain a NUL character" });
    }
  });

export const jobParamsSchema = z.strictObject({ id: ulidSchema });
export const jobListQuerySchema = z.strictObject({
  rig: rigUuidSchema.optional(),
  op: z.enum([...JOB_OPS, "new"]).optional(),
  /** The jobs inside this one. Without it, only jobs that belong to no other are listed. */
  parent: ulidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: ulidSchema.optional(),
});
const time = z.number().int();
export const jobProgressSchema = z.object({
  /** Every task of the job, also those that haven't started. */
  tasksPlanned: z.number().int().nonnegative(),
  /** Tasks that started, each counted once however often it was retried. */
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
  /** The job this one belongs to, such as the `rig new` that started it. */
  parentJobId: ulidSchema.nullable(),
  startedAt: time.nullable(),
  endedAt: time.nullable(),
  createdAt: time,
  updatedAt: time,
  commits: z.array(z.object({ sha: z.string(), scope: z.string().nullable(), committedAt: time })),
  progress: jobProgressSchema.optional(),
  /** Only for `op: "build"`. */
  build: buildSummarySchema.optional(),
});
export const jobListSchema = z.array(jobSchema);

const relativePath = z
  .string()
  .min(1)
  .refine(
    (path) =>
      !/^(?:[\\/]|[a-z]:)/i.test(path) &&
      !path.includes("\0") &&
      !path.split(/[\\/]/).includes(".."),
    "Expected a rig-relative path",
  );
const count = z.number().int().nonnegative();
const diffHunkSchema = z.object({
  header: z.string(),
  oldStart: count,
  newStart: count,
  lines: z.array(z.object({ kind: z.enum(["context", "add", "del", "note"]), text: z.string() })),
});
const changedFileSchema = z.object({
  path: relativePath,
  oldPath: relativePath.nullable(),
  change: z.enum(["added", "modified", "deleted", "renamed"]),
  binary: z.boolean(),
  additions: count,
  deletions: count,
  hunks: z.array(diffHunkSchema),
  truncated: z.boolean(),
});
export const jobChangesSchema = z.object({
  jobId: ulidSchema,
  rig: z.object({ uuid: rigUuidSchema, id: z.string() }),
  commits: z.array(
    z.object({
      seq: count,
      sha: commitIdSchema,
      scope: z.string().nullable(),
      committedAt: time,
      subject: z.string().max(200),
      state: z.enum(["present", "missing"]),
      onBranch: z.boolean(),
      files: z.array(changedFileSchema),
      truncated: z.boolean(),
    }),
  ),
  totals: z.object({ commits: count, files: count, additions: count, deletions: count }),
});
export const jobChangesErrorCodes = ["rig_unavailable", "not_a_repository", "git_failed"] as const;
export type JobChanges = z.infer<typeof jobChangesSchema>;
export type Job = z.infer<typeof jobSchema>;
export type JobRequest = z.infer<typeof jobRequestSchema>;
export type JobFlags = z.infer<typeof jobFlagsSchema>;
