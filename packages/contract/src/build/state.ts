import { z } from "zod";
import { contentIdSchema, hostnameSchema, levelIdSchema } from "../ids.js";

export const BUILD_STATES = ["running", "waiting", "paused", "stopped", "finished"] as const;
export const BUILD_REASONS = [
  "usage_limit",
  "course_busy",
  "review",
  "spending_limit",
  "repeated_failures",
  "approval_failed",
  "not_ready",
  "job_stopped",
  "cancelled",
  "interrupted",
  "complete",
  "incomplete",
] as const;
export const BUILD_SETUP_OPS = ["approve", "plan-edit"] as const;
export const buildStateSchema = z.enum(BUILD_STATES);
export const buildReasonSchema = z.enum(BUILD_REASONS);
export type BuildState = z.infer<typeof buildStateSchema>;
export type BuildReason = z.infer<typeof buildReasonSchema>;
export const buildUnitSchema = z.enum(["lesson", "challenge", "card", "bridge"]);
export type BuildUnit = z.infer<typeof buildUnitSchema>;
const count = z.int().nonnegative();
const progress = z.strictObject({ done: count, total: count });
export const buildTotalsSchema = z.strictObject({ lessons: progress, challenges: progress });
export type BuildTotals = z.infer<typeof buildTotalsSchema>;
export const buildPartSchema = progress.extend({
  id: contentIdSchema,
  title: z.string().min(1),
  index: z.int().positive(),
  of: z.int().positive(),
  op: z.enum(["author", "assess"]),
  unit: buildUnitSchema,
  state: z.enum(["done", "partial", "pending", "waiting", "unsupported"]),
});
export type BuildPart = z.infer<typeof buildPartSchema>;
const request = z
  .strictObject({
    site: hostnameSchema.optional(),
    page: z.url().max(2048).optional(),
    reason: z.string().min(1).max(300),
  })
  .refine((r) => (r.site === undefined) !== (r.page === undefined));
export const buildProblemSchema = z.strictObject({
  scope: z.string().min(1),
  node: contentIdSchema,
  level: levelIdSchema.optional(),
  code: z.string().min(1),
  message: z.string().max(500),
  siteRequests: z.array(request).max(5).optional(),
});
export type BuildProblem = z.infer<typeof buildProblemSchema>;
