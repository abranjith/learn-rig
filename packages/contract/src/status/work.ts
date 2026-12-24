import { z } from "zod";
import type { JobLogEvent, taskStatusSchema } from "../schemas/job-log.js";

/**
 * What the tasks of a job are doing now, worked out from its log (FEAT-027). Used by the app, the
 * server and the terminal. Pure and browser-safe. Waiting is a state of a build, not of a task.
 */

export const workActionSchema = z.enum(["reading", "writing", "checking", "retrying", "saving"]);
export type WorkAction = z.infer<typeof workActionSchema>;
type TaskStatus = z.infer<typeof taskStatusSchema>;

export interface WorkScope {
  readonly node?: string;
  readonly level?: string;
}

/**
 * The topic and depth of a task: `node:<id>/<level>…`, `node:<id>/cards`, `node:<id>/scenarios`
 * or `node:<id>/refresh`; `{}` for any other scope.
 */
export function parseWorkScope(scope: string): WorkScope {
  const match = /^node:([^/]+)\/([^/]+)/.exec(scope);
  const [, node, what] = match ?? [];
  if (node === undefined || what === undefined) return {};
  if (/^L\d$/.test(what)) return { node, level: what };
  return ["cards", "scenarios", "refresh"].includes(what) ? { node } : {};
}

export interface WorkTask {
  readonly taskId: string;
  readonly scope: string;
  readonly attempt: number;
  readonly action: WorkAction;
  /** Only the host of the page being read. The agent chose the address, so it is plain text. */
  readonly site?: string;
  readonly changedSeq: number;
}

export interface WorkEnd {
  readonly scope: string;
  readonly status: TaskStatus;
  readonly at: string;
  readonly code?: string;
}

export interface WorkState {
  /** The planned task ids from `job_plan`; undefined for logs written before it existed. */
  readonly planned?: readonly string[];
  readonly running: ReadonlyMap<string, WorkTask>;
  readonly ended: ReadonlyMap<string, WorkEnd>;
  readonly lastSeq: number;
}

export const initialWorkState: WorkState = { running: new Map(), ended: new Map(), lastSeq: -1 };

function hostOf(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    return new URL(url).hostname || undefined;
  } catch {
    return undefined;
  }
}

/** What an agent event says about the work; undefined when it says nothing. */
function agentWork(event: {
  readonly type: string;
  readonly [key: string]: unknown;
}): { action: WorkAction; site?: string | undefined } | undefined {
  if (event.type === "structured_output") return { action: "writing" };
  if (event.type !== "tool_call" || typeof event.tool !== "object" || event.tool === null)
    return undefined;
  const tool = event.tool as { kind?: unknown; url?: unknown };
  switch (tool.kind) {
    case "web_fetch":
      return { action: "reading", site: hostOf(tool.url) };
    case "file_read":
    case "mcp":
    case "web_search":
      return { action: "reading" };
    case "file_write":
      return { action: "writing" };
    default:
      return undefined;
  }
}

/** Applies one log event. Never throws; an event that was already applied changes nothing. */
export function reduceWork(state: WorkState, event: JobLogEvent): WorkState {
  if (event.seq <= state.lastSeq) return state;
  const next = { ...state, lastSeq: event.seq };
  if (event.type === "job_plan")
    return { ...next, planned: event.tasks.map(({ taskId }) => taskId) };
  if (event.type === "job_end") return { ...next, running: new Map() };
  if (!("taskId" in event)) return next;

  const { taskId } = event;
  const task = state.running.get(taskId);
  const put = (changed: Omit<WorkTask, "taskId" | "changedSeq">): WorkState => ({
    ...next,
    running: new Map(state.running).set(taskId, { ...changed, taskId, changedSeq: event.seq }),
  });
  if (event.type === "task_start") {
    const { scope, attempt } = event;
    return put({ scope, attempt, action: attempt > 1 ? "retrying" : "writing" });
  }
  if (event.type === "task_end") {
    const running = new Map(state.running);
    running.delete(taskId);
    const end: WorkEnd = {
      scope: task?.scope ?? taskId,
      status: event.status,
      at: event.at,
      ...(event.error ? { code: event.error.code } : {}),
    };
    return { ...next, running, ended: new Map(state.ended).set(taskId, end) };
  }
  if (!task) return next;
  const { scope, attempt } = task;
  const move = (action: WorkAction, site?: string) =>
    put({ scope, attempt, action, ...(site === undefined ? {} : { site }) });
  switch (event.type) {
    case "agent_event": {
      const work = agentWork(event.event);
      return work ? move(work.action, work.site) : next;
    }
    case "usage":
    case "ids_assigned":
    case "source_recorded":
    case "source_unrecorded":
      return move("checking");
    case "gate_result":
      return event.ok ? move("saving") : next;
    case "retry":
      return move("retrying");
    default:
      return next;
  }
}

export interface WorkNow extends WorkScope {
  readonly action: WorkAction;
  readonly scope: string;
  readonly site?: string;
  /** How many more tasks are running. */
  readonly others: number;
}

/** The task that changed last, for a single line of status. */
export function workNow(state: WorkState): WorkNow | undefined {
  let latest: WorkTask | undefined;
  for (const task of state.running.values())
    if (!latest || task.changedSeq > latest.changedSeq) latest = task;
  if (!latest) return undefined;
  const { action, scope, site } = latest;
  return {
    action,
    scope,
    ...parseWorkScope(scope),
    ...(site === undefined ? {} : { site }),
    others: state.running.size - 1,
  };
}
