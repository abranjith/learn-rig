import { appendFile, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import type { HomeContext } from "@learn-rig/store";

/** An event without the fields that `LogWriter` fills in. */
export type LogData = JobLogEvent extends infer E
  ? E extends JobLogEvent
    ? Omit<E, "v" | "jobId" | "seq" | "at"> & { at?: string }
    : never
  : never;

const START = Date.parse("2026-12-24T00:00:00.000Z");
/** A time in the logs, `minutes` after the first one. */
export const minute = (minutes: number) => new Date(START + minutes * 60_000).toISOString();

/** Writes a job's log the way a command does: one line at a time. */
export class LogWriter {
  readonly id: string;
  readonly #file: string;
  #seq = 0;

  constructor(home: HomeContext, id: string) {
    this.id = id;
    this.#file = join(home.layout.jobs, `${id}.jsonl`);
  }

  async add(...events: LogData[]): Promise<void> {
    const lines = events.map((data) => {
      const event = { v: 1, jobId: this.id, seq: this.#seq++, at: minute(0), ...data };
      return `${JSON.stringify(jobLogEventSchema.parse(event))}\n`;
    });
    await appendFile(this.#file, lines.join(""));
  }
}

export function jobStart(
  op: string,
  uuid: string | undefined,
  { parent, args = {} }: { parent?: string; args?: Record<string, unknown> } = {},
): LogData {
  return {
    type: "job_start",
    op,
    opVersion: "1.0.0",
    origin: "cli",
    ...(parent === undefined ? {} : { parent }),
    rig: { ...(uuid === undefined ? {} : { uuid, id: "aws-mini" }), path: "paper" },
    args,
    concurrency: 1,
  };
}

export function jobEnd(status: "succeeded" | "failed" | "cancelled" = "succeeded"): LogData {
  return {
    type: "job_end",
    status,
    exitCode: status === "succeeded" ? 0 : 1,
    commits: 0,
    costUsd: 0,
  };
}

/** Task ids are plain ids, so make one from a scope. */
export const taskId = (scope: string) => scope.toLowerCase().replace(/[^a-z0-9]+/g, "-");
export const taskStart = (scope: string, attempt = 1, at = minute(0)): LogData => ({
  type: "task_start",
  taskId: taskId(scope),
  scope,
  attempt,
  at,
});
export const taskEnd = (scope: string, error?: string, at = minute(0)): LogData => ({
  type: "task_end",
  taskId: taskId(scope),
  status: error === undefined ? "succeeded" : "failed",
  at,
  ...(error === undefined ? {} : { error: { code: error, message: "private detail" } }),
});
export const commit = (scope: string, sha = "a"): LogData => ({
  type: "commit",
  taskId: taskId(scope),
  sha: sha.repeat(40).slice(0, 40),
  scope,
  committedAt: minute(0),
  paths: ["file"],
});
export const plan = (...scopes: string[]): LogData => ({
  type: "job_plan",
  tasks: scopes.map((scope) => ({ taskId: taskId(scope), scope })),
});
export const buildState = (
  state: Extract<JobLogEvent, { type: "build_state" }>["state"],
  reason?: Extract<JobLogEvent, { type: "build_state" }>["reason"],
  continuesAt?: string,
): LogData => ({
  type: "build_state",
  state,
  ...(reason === undefined ? {} : { reason }),
  message: "",
  ...(continuesAt === undefined ? {} : { continuesAt }),
});

/** Holds a lock as a running command does. Returns the path of the file. */
export async function writeLock(
  home: HomeContext,
  name: string,
  jobId: string,
  pid = process.pid,
): Promise<string> {
  const file = join(home.layout.locks, `${name}.lock`);
  await writeFile(
    file,
    JSON.stringify({ jobId, op: "build", pid, hostname: hostname(), startedAt: minute(0) }),
  );
  return file;
}
