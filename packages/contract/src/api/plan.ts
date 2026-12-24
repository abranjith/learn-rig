import { z } from "zod";
import { courseUpdateSchema } from "../curriculum/course-update.js";
import { openWebNameSchema } from "../curriculum/open-web-names.js";
import { coursePlanSchema } from "../curriculum/plan.js";
import { siteRequestViewSchema } from "../curriculum/site-requests.js";
import { rigUuidSchema } from "../ids.js";
import { researchRequestSchema, reviseRequestSchema } from "../ops/args.js";
import { changeSchema } from "../schemas/change-set.js";
import { buildSummarySchema } from "./builds.js";

/** The names a run on the open web may use, and whether the learner must agree to share them. */
export const openWebSchema = z.object({
  /** True when the course has sources of the learner's own. */
  private: z.boolean(),
  names: z.array(openWebNameSchema),
});
export type OpenWeb = z.infer<typeof openWebSchema>;

/**
 * `POST /api/rigs/:rig/open-web-names`: the names one request would use, before it is sent. The
 * body is that request without its course. It starts and changes nothing.
 */
export const openWebNamesRequestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("revise"), args: reviseRequestSchema }),
  z.strictObject({ op: z.literal("research"), args: researchRequestSchema }),
]);
export type OpenWebNamesRequest = z.infer<typeof openWebNamesRequestSchema>;

/** `GET /api/rigs/:rig/plan`: everything the plan page shows (FEAT-028). */
export const planResponseSchema = z.object({
  rig: z.object({ uuid: rigUuidSchema, id: z.string(), title: z.string() }),
  plan: coursePlanSchema,
  /** Structured, so the app words them itself. Empty when nothing waits. */
  pendingChanges: z.array(changeSchema),
  /** The pending changes of an approved course as one view (FEAT-030); null when nothing waits. */
  update: courseUpdateSchema.nullable(),
  /** What a note about this course would use (FEAT-030). */
  openWeb: openWebSchema,
  /** Sites and pages lessons asked for, also lessons the newest build couldn't write. */
  siteRequests: z.array(siteRequestViewSchema),
  /** True when the course is outside Git and `git-init` isn't `always`. */
  needsGitConsent: z.boolean(),
  /** The newest build of this course, or null. */
  build: buildSummarySchema.nullable(),
});
export type PlanResponse = z.infer<typeof planResponseSchema>;
