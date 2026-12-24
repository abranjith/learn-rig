import { z } from "zod";
import { coursePlanSchema } from "../curriculum/plan.js";
import { rigUuidSchema } from "../ids.js";
import { changeSchema } from "../schemas/change-set.js";
import { buildSummarySchema } from "./builds.js";

/** `GET /api/rigs/:rig/plan`: everything the plan page shows (FEAT-028). */
export const planResponseSchema = z.object({
  rig: z.object({ uuid: rigUuidSchema, id: z.string(), title: z.string() }),
  plan: coursePlanSchema,
  /** Structured, so the app words them itself. Empty when nothing waits. */
  pendingChanges: z.array(changeSchema),
  /** True when the course is outside Git and `git-init` isn't `always`. */
  needsGitConsent: z.boolean(),
  /** The newest build of this course, or null. */
  build: buildSummarySchema.nullable(),
});
export type PlanResponse = z.infer<typeof planResponseSchema>;
