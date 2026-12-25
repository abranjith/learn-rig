import {
  initialWorkState,
  type Job,
  type JobLogEvent,
  jobProblemCodeSchema,
  reduceWork,
  type WorkState,
} from "@learn-rig/contract";
import type { StepState } from "@learn-rig/ui";
import { jobPending } from "../../api/queries.js";

/**
 * What a task that creates a course has come to. The only file here that knows how its log is
 * built: a parent job holds one job for the outline, one that searches the web for sources and,
 * with own sources, one that matches those.
 */

/** A job with its log. */
export interface LoggedJob {
  readonly job: Job;
  readonly events: readonly JobLogEvent[];
}

export type StageId = "topics" | "sources" | "notes";
export interface Stage {
  readonly id: StageId;
  readonly state: StepState;
  /** The job of the stage, once it has one. */
  readonly child?: LoggedJob;
  /** Chapters, once they are known. */
  readonly done?: number;
  readonly total?: number;
}

export type CreationState =
  | { readonly kind: "running" | "ready" | "stopped" | "interrupted" }
  | { readonly kind: "chapters_failed"; readonly chapters: readonly string[] }
  | {
      readonly kind: "failed";
      readonly reason: string | undefined;
      readonly items: readonly string[];
    };

/** Whether own sources were chosen: a list from the app, `{ local, mcp }` from a terminal. */
function hasOwnSources({ sources }: Job["args"]): boolean {
  if (typeof sources !== "object" || sources === null) return false;
  if (Array.isArray(sources)) return sources.length > 0;
  return ["local", "mcp"].some((type) => {
    const ids = (sources as Record<string, unknown>)[type];
    return Array.isArray(ids) && ids.length > 0;
  });
}

function stageOf({ job, events }: LoggedJob): StageId | undefined {
  if (job.op === "new") return "topics";
  if (job.op !== "research") return undefined;
  const start = events.find((event) => event.type === "job_start");
  return (start?.args ?? job.args).mode === "notes" ? "notes" : "sources";
}

const workOf = (events: readonly JobLogEvent[]): WorkState =>
  events.reduce(reduceWork, initialWorkState);

/** The jobs by stage; the last one of a stage counts. */
function byStage(children: readonly LoggedJob[]) {
  const found = new Map<StageId, LoggedJob>();
  for (const child of children) {
    const stage = stageOf(child);
    if (stage) found.set(stage, child);
  }
  return found;
}

function stateOf({ status }: Job): StepState {
  if (jobPending(status)) return "current";
  if (status === "succeeded") return "done";
  return status === "failed" ? "attention" : "stopped";
}

export function creationStages(job: Job, children: readonly LoggedJob[]): Stage[] {
  const found = byStage(children);
  const running = jobPending(job.status);
  const ids: StageId[] = ["topics", "sources"];
  if (hasOwnSources(job.args) || found.has("notes")) ids.push("notes");
  // Between two jobs the next stage is the current one.
  const next = running ? ids.find((id) => !found.has(id)) : undefined;
  const active = [...found.values()].some((child) => jobPending(child.job.status));
  return ids.map((id) => {
    const child = found.get(id);
    if (!child) {
      const state = id === next && !active ? "current" : running ? "waiting" : "stopped";
      return { id, state };
    }
    // A task that has ended can't have a part that runs.
    const own = stateOf(child.job);
    const state = own === "current" && !running ? "stopped" : own;
    const { planned, ended } = workOf(child.events);
    if (id === "topics" || !planned?.length) return { id, state, child };
    const done = [...ended.values()].filter(({ status }) => status === "succeeded").length;
    return { id, state, child, done, total: planned.length };
  });
}

const failedTasks = ({ events }: LoggedJob) =>
  [...workOf(events).ended].filter(
    ([, { status }]) => status === "failed" || status === "cancelled",
  );

/** The job stopped for this reason, and trying one chapter again wouldn't help. */
function stopCode(events: readonly JobLogEvent[]): string | undefined {
  const stopped = events.find((event) => event.type === "job_stopped");
  return stopped?.code === "spending_limit" ? "budget_exceeded" : stopped?.code;
}

/** `events` are the task's own; `children` its jobs, oldest first. */
export function creationState(
  job: Job,
  events: readonly JobLogEvent[],
  children: readonly LoggedJob[],
): CreationState {
  if (jobPending(job.status)) return { kind: "running" };
  if (job.status === "cancelled") return { kind: "stopped" };
  if (job.status === "interrupted") return { kind: "interrupted" };
  if (job.status === "succeeded" && job.rigUuid !== null) return { kind: "ready" };

  const problem = events.find((event) => event.type === "job_problem");
  if (problem) {
    const reason = jobProblemCodeSchema.safeParse(problem.code).data;
    return { kind: "failed", reason, items: problem.items ?? [] };
  }
  const stopped = [events, ...children.map((child) => child.events)]
    .map(stopCode)
    .find((code) => code !== undefined);
  const sources = byStage(children).get("sources");
  const chapters = sources ? failedTasks(sources).map(([id]) => id) : [];
  if (job.rigUuid !== null && stopped === undefined && chapters.length > 0)
    return { kind: "chapters_failed", chapters };
  const code = children
    .flatMap(failedTasks)
    .map(([, end]) => end.code)
    .find((item) => item !== undefined);
  return { kind: "failed", reason: stopped ?? code, items: [] };
}
