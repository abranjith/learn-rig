import type { Job, PlanResponse } from "@learn-rig/contract";
import { jobPending } from "../../api/queries.js";

/** The tasks the plan page follows. A build has its own panel. */
export const PLAN_OPS = ["plan-edit", "research", "revise", "approve", "revert"] as const;
export type PlanOp = (typeof PLAN_OPS)[number];
export const isPlanOp = (op: string): op is PlanOp => (PLAN_OPS as readonly string[]).includes(op);

export type PlanState =
  | "building"
  | "waiting"
  | "draft"
  | "changes"
  | "ready"
  | "partial"
  | "complete";
export type PlanPageState = "working" | PlanState;

type Plan = PlanResponse["plan"];

export const unfinishedParts = (plan: Pick<Plan, "parts">) =>
  plan.parts.filter(({ state }) => state !== "done" && state !== "unsupported");

export const waitingSites = (plan: Pick<Plan, "siteAccess">) =>
  plan.siteAccess.filter(({ state }) => state === "waiting").map(({ site }) => site);

/** Whether something is written already. */
export const hasStarted = (plan: Pick<Plan, "chapters" | "parts">) =>
  plan.parts.some(({ started }) => started) ||
  plan.chapters.some(({ topics }) => topics.some(({ written }) => written));

/** What the page offers. The first match wins. A running task only blocks, so it comes first. */
export function planPageState(
  { plan, pendingChanges, build }: PlanResponse,
  job?: Pick<Job, "op" | "status">,
): PlanPageState {
  if (job && isPlanOp(job.op) && jobPending(job.status)) return "working";
  if (build?.state === "running") return "building";
  if (build?.state === "waiting") return "waiting";
  if (plan.status === "proposed") return "draft";
  if (pendingChanges.length > 0 || waitingSites(plan).length > 0) return "changes";
  if (unfinishedParts(plan).length === 0) return "complete";
  return hasStarted(plan) ? "partial" : "ready";
}

/** The state without the running task, which has its own line on the page. */
export const planState = (response: PlanResponse) => planPageState(response) as PlanState;
