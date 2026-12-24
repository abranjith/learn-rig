import {
  type Job,
  type JobLogEvent,
  jobLogEventSchema,
  type NewRigOptions,
} from "@learn-rig/contract";
import { rig } from "../../support/fake-api.js";
import { id, jobFixture } from "../jobs/fixtures.js";

export const options: NewRigOptions = {
  library: { path: "/data/courses", state: "ready" },
  needsGitConsent: true,
  sources: [
    { id: "notes", type: "local" },
    { id: "wiki", type: "mcp" },
  ],
  takenIds: ["taken"],
};

export const creationId = id;
export const childId = (n: number) => `01ARZ3NDEKTSV4RRFFQ69G5FB${n}`;

/** A task that creates a course; without a course until `rigUuid` is given. */
export const creation = (overrides: Partial<Job> = {}): Job =>
  jobFixture({
    op: "new",
    rigUuid: null,
    rigId: null,
    args: { id: "brewing-green-tea" },
    status: "running",
    exitCode: null,
    endedAt: null,
    ...overrides,
  });
/** The same task when the course has been saved. */
export const saved = (overrides: Partial<Job> = {}): Job =>
  creation({ rigUuid: rig.uuid, rigId: rig.id, ...overrides });

export const child = (n: number, overrides: Partial<Job> = {}): Job =>
  jobFixture({
    id: childId(n),
    op: n === 1 ? "new" : "research",
    parentJobId: creationId,
    ...overrides,
  });

type Data = { type: JobLogEvent["type"]; [key: string]: unknown };
export const log = (jobId: string, ...events: Data[]): JobLogEvent[] =>
  events.map((data, seq) =>
    jobLogEventSchema.parse({ v: 1, seq, jobId, at: "2026-12-24T00:00:00.000Z", ...data }),
  );
export const start = (op: string, args: Record<string, unknown> = {}): Data => ({
  type: "job_start",
  op,
  opVersion: "1",
  origin: "cli",
  rig: { path: "tea" },
  args,
  concurrency: 1,
});
export const plan = (...tasks: string[]): Data => ({
  type: "job_plan",
  tasks: tasks.map((taskId) => ({ taskId, scope: `track:${taskId}` })),
});
export const taskStart = (taskId: string, attempt = 1, scope = `track:${taskId}`): Data => ({
  type: "task_start",
  taskId,
  scope,
  attempt,
});
export const taskEnd = (taskId: string, code?: string): Data => ({
  type: "task_end",
  taskId,
  status: code === undefined ? "succeeded" : "failed",
  ...(code === undefined ? {} : { error: { code, message: "private detail" } }),
});
export const stop = (code: string): Data => ({ type: "job_stopped", code, message: "private" });
export const problem = (code: string, items?: string[]): Data => ({
  type: "job_problem",
  code,
  ...(items ? { items } : {}),
});
