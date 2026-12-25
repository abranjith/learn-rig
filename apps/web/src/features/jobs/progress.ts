import type { JobLogEvent, SourceVia } from "@learn-rig/contract";

type Gate = Pick<
  Extract<JobLogEvent, { type: "gate_result" }>,
  "ok" | "errors" | "warnings" | "diagnostics"
>;
type End = Extract<JobLogEvent, { type: "task_end" }>;

export interface TaskProgress {
  taskId: string;
  scope: string;
  state: "running" | End["status"];
  attempt: number;
  retries: number;
  lastGate?: Gate & { hiddenDiagnostics: number };
  commit?: Pick<Extract<JobLogEvent, { type: "commit" }>, "sha" | "paths">;
  error?: NonNullable<End["error"]>;
  /** When the first try started and the last one ended, in milliseconds. */
  startedAt?: number;
  endedAt?: number;
  /** Sources that were recorded for what this task wrote. */
  sources: SourceVia[];
  /** Addresses of other pages it opened, and of pages it could not open. */
  opened: string[];
  refused: string[];
}

const add = (list: string[], item: string | undefined) => {
  if (item !== undefined && !list.includes(item)) list.push(item);
};
const addressOf = (via: SourceVia) => (via.type === "web" ? via.url : undefined);

/** A task's sources and pages, whichever attempt found them. */
function readPages(task: TaskProgress, event: JobLogEvent) {
  switch (event.type) {
    case "source_recorded": {
      const key = JSON.stringify(event.via);
      if (!task.sources.some((via) => JSON.stringify(via) === key)) task.sources.push(event.via);
      break;
    }
    case "web_page":
      add(event.ok ? task.opened : task.refused, event.ok ? event.finalUrl : event.url);
      break;
    case "page_checked":
      add(event.result === "readable" ? task.opened : task.refused, addressOf(event.via));
      break;
  }
}

/** Each address in one list only: a used source, else an opened page, else a refused one. */
function sortPages(task: TaskProgress) {
  const used = new Set(task.sources.map(addressOf));
  task.opened = task.opened.filter((url) => !used.has(url));
  task.refused = task.refused.filter((url) => !used.has(url) && !task.opened.includes(url));
}

/** Fold the ordered log, keeping an unfinished task visible when the log ends early. */
export function summarizeProgress(events: readonly JobLogEvent[]) {
  const tasks = new Map<string, TaskProgress>();
  const retried = new Map<string, number>();
  const commits = new Set<string>();
  let planned: number | undefined;
  let end: Pick<Extract<JobLogEvent, { type: "job_end" }>, "status" | "exitCode"> | undefined;
  let lastSeq = -1;
  for (const event of events) {
    if (event.seq <= lastSeq || end) continue;
    lastSeq = event.seq;
    if (event.type === "job_end") {
      end = { status: event.status, exitCode: event.exitCode };
      continue;
    }
    if (event.type === "job_plan") {
      planned = event.tasks.length;
      continue;
    }
    if (!("taskId" in event)) continue;
    const task = tasks.get(event.taskId);
    if (event.type === "task_start") {
      if (!task) {
        tasks.set(event.taskId, {
          taskId: event.taskId,
          scope: event.scope,
          state: "running",
          attempt: event.attempt,
          retries: 0,
          startedAt: Date.parse(event.at),
          sources: [],
          opened: [],
          refused: [],
        });
      } else if (task.state === "running" && event.attempt > task.attempt) {
        task.attempt = event.attempt;
      }
      continue;
    }
    // The runner may cancel a queued task without ever starting it.
    if (
      !task &&
      event.type === "task_end" &&
      (event.status === "skipped" || (event.status === "cancelled" && event.attempts === 0))
    ) {
      tasks.set(event.taskId, {
        taskId: event.taskId,
        scope: event.taskId,
        state: event.status,
        attempt: 0,
        retries: 0,
        sources: [],
        opened: [],
        refused: [],
        ...(event.error ? { error: event.error } : {}),
      });
      continue;
    }
    if (task?.state !== "running" || ("attempt" in event && event.attempt !== task.attempt))
      continue;
    readPages(task, event);
    switch (event.type) {
      case "gate_result":
        task.lastGate = {
          ok: event.ok,
          errors: event.errors,
          warnings: event.warnings,
          diagnostics: event.diagnostics.slice(0, 5),
          hiddenDiagnostics: Math.max(0, event.diagnostics.length - 5),
        };
        break;
      case "retry":
        if (retried.get(task.taskId) === event.attempt) break;
        retried.set(task.taskId, event.attempt);
        task.retries++;
        break;
      case "commit":
        commits.add(event.sha);
        task.commit = { sha: event.sha, paths: event.paths };
        break;
      case "task_end":
        task.state = event.status;
        task.endedAt = Date.parse(event.at);
        if (event.error) task.error = event.error;
        break;
    }
  }
  const rows = [...tasks.values()];
  rows.forEach(sortPages);
  return {
    tasks: rows,
    job: {
      // Logs written before `job_plan` existed only show the tasks seen so far.
      tasksPlanned: planned ?? rows.length,
      tasksStarted: rows.filter(({ attempt }) => attempt > 0).length,
      tasksEnded: rows.filter(({ state }) => state !== "running").length,
      commits: commits.size,
      ...(end ? { end } : {}),
    },
  };
}
