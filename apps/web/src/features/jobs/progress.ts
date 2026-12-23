import type { JobLogEvent } from "@learn-rig/contract";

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
  costUsd: number;
}

/** Fold the ordered log, keeping an unfinished task visible when the log ends early. */
export function summarizeProgress(events: readonly JobLogEvent[]) {
  const tasks = new Map<string, TaskProgress>();
  const retried = new Map<string, number>();
  const commits = new Set<string>();
  let costUsd = 0;
  let planned: number | undefined;
  let end: Pick<Extract<JobLogEvent, { type: "job_end" }>, "status" | "exitCode"> | undefined;
  let lastSeq = -1;
  for (const event of events) {
    if (event.seq <= lastSeq || end) continue;
    lastSeq = event.seq;
    if (event.type === "job_end") {
      end = { status: event.status, exitCode: event.exitCode };
      costUsd = event.costUsd ?? costUsd;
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
          costUsd: 0,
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
        costUsd: 0,
        ...(event.error ? { error: event.error } : {}),
      });
      continue;
    }
    if (task?.state !== "running" || ("attempt" in event && event.attempt !== task.attempt))
      continue;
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
      case "usage":
        task.costUsd += event.costUsd ?? 0;
        costUsd += event.costUsd ?? 0;
        break;
      case "commit":
        commits.add(event.sha);
        task.commit = { sha: event.sha, paths: event.paths };
        break;
      case "task_end":
        task.state = event.status;
        if (event.error) task.error = event.error;
        break;
    }
  }
  const rows = [...tasks.values()];
  return {
    tasks: rows,
    job: {
      // Logs written before `job_plan` existed only show the tasks seen so far.
      tasksPlanned: planned ?? rows.length,
      tasksStarted: rows.filter(({ attempt }) => attempt > 0).length,
      tasksEnded: rows.filter(({ state }) => state !== "running").length,
      commits: commits.size,
      costUsd,
      ...(end ? { end } : {}),
    },
  };
}
