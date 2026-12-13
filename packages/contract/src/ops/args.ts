import { z } from "zod";
import { contentIdSchema, levelIdSchema, ulidSchema } from "../ids.js";

/**
 * Argument schemas of the runner's ops (FEAT-004 D2). They live in the contract so the server
 * (FEAT-008) can validate a job request without importing the runner. Later ops add theirs here.
 */

/** The part of a rig an op works on: everything, a track, a node, and optionally one level. */
export const scopeArgsSchema = z.strictObject({
  track: contentIdSchema.optional(),
  node: contentIdSchema.optional(),
  level: levelIdSchema.optional(),
});
export type ScopeArgs = z.infer<typeof scopeArgsSchema>;

/** `rig review <rig> [--track t] [--node n] [--level L] [--no-bridges]`. */
export const reviewArgsSchema = scopeArgsSchema
  .extend({ bridges: z.boolean().default(true) })
  .refine((args) => args.track === undefined || args.node === undefined, {
    message: "give --track or --node, not both",
  });
export type ReviewArgs = z.infer<typeof reviewArgsSchema>;

/** `rig revert <job-id> [--rig <rig>]`. */
export const revertArgsSchema = z.strictObject({
  job: ulidSchema,
  /** The rig folder; needed only when the job log is missing. */
  rig: z.string().min(1).optional(),
});
export type RevertArgs = z.infer<typeof revertArgsSchema>;
