import { z } from "zod";
import { hostnameSchema, timestampSchema } from "../ids.js";
import { plannedUrlProblem } from "../web-address.js";
import { pageDateSchema } from "./sources.js";

/** Most entries of each list in `research.yaml`. */
export const MAX_LEFT_OUT = 40;
export const MAX_REFERENCES = 12;
export const MAX_AVOIDED_SITES = 100;
export const MAX_RESEARCH_QUESTIONS = 20;

/** A main reference behind the outline, by its final address. */
export const researchReferenceSchema = z.strictObject({
  url: z
    .url()
    .max(2048)
    .superRefine((value, ctx) => {
      const problem = plannedUrlProblem(value);
      if (problem !== undefined)
        ctx.addIssue({ code: "custom", message: `a reference ${problem}` });
    }),
  title: z.string().min(1).max(200),
  why: z.string().min(1).max(300),
  openedAt: timestampSchema,
  published: pageDateSchema.optional(),
});
export type ResearchReference = z.infer<typeof researchReferenceSchema>;

/** Something the outline, or an update of it, leaves out, and why. */
export const leftOutSchema = z.strictObject({
  title: z.string().min(1).max(200),
  why: z.string().min(1).max(300),
});
export type LeftOut = z.infer<typeof leftOutSchema>;

/**
 * `research.yaml` at the rig root (Rig Contract 1.3, optional): what the outline left out, the
 * references behind it, sites the learner doesn't want and questions for the learner. Only an op
 * with a single task writes it, so parallel tasks never conflict on it.
 */
export const researchFileSchema = z.strictObject({
  leftOut: z.array(leftOutSchema).max(MAX_LEFT_OUT).default([]),
  references: z.array(researchReferenceSchema).max(MAX_REFERENCES).default([]),
  avoid: z.array(hostnameSchema).max(MAX_AVOIDED_SITES).default([]),
  questions: z.array(z.string().min(1).max(500)).max(MAX_RESEARCH_QUESTIONS).default([]),
});
export type ResearchNotes = z.infer<typeof researchFileSchema>;
