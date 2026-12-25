import { type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import { expect, it } from "vitest";
import { summarizeProgress } from "../../../src/features/jobs/progress.js";

const at = "2026-12-16T00:00:00.000Z";
const jobId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const start = (taskId: string, attempt = 1) => ({
  type: "task_start",
  taskId,
  scope: `node:${taskId}`,
  attempt,
});
const gate = (ok: boolean, attempt: number) => ({
  type: "gate_result",
  taskId: "alpha",
  attempt,
  ok,
  errors: Number(!ok),
  warnings: 0,
  diagnostics: ok
    ? []
    : [
        {
          code: "broken",
          severity: "error",
          message: "review the file",
          file: "note.md",
          field: "body",
        },
      ],
});
const usage = (taskId: string, costUsd: number) => ({
  type: "usage",
  taskId,
  attempt: 1,
  costUsd,
  inputTokens: 1,
  outputTokens: 2,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});
const events = (...records: object[]): JobLogEvent[] =>
  records.map((record, seq) => jobLogEventSchema.parse({ v: 1, at, jobId, seq, ...record }));

it("follows concurrent tasks through a failed gate, retry, commit and success", () => {
  const result = summarizeProgress(
    events(
      start("alpha"),
      start("beta"),
      usage("alpha", 0.25),
      usage("beta", 0.5),
      gate(false, 1),
      { type: "retry", taskId: "alpha", attempt: 1, reason: "gates" },
      start("alpha", 2),
      gate(true, 2),
      {
        type: "commit",
        taskId: "alpha",
        sha: "a".repeat(40),
        scope: "node:alpha",
        committedAt: at,
        paths: ["note.md"],
      },
      { type: "task_end", taskId: "alpha", status: "succeeded", attempts: 2 },
    ),
  );
  expect(result.tasks).toMatchObject([
    {
      taskId: "alpha",
      state: "succeeded",
      attempt: 2,
      retries: 1,
      lastGate: { ok: true },
      commit: { paths: ["note.md"] },
      startedAt: Date.parse(at),
      endedAt: Date.parse(at),
    },
    { taskId: "beta", state: "running", attempt: 1 },
  ]);
  expect(result.job).toEqual({
    tasksPlanned: 2,
    tasksStarted: 2,
    tasksEnded: 1,
    commits: 1,
  });
});

it("takes the total from the plan, before every task has started and after a retry", () => {
  const plan = {
    type: "job_plan",
    tasks: ["alpha", "beta", "gamma"].map((taskId) => ({ taskId, scope: `node:${taskId}` })),
  };
  expect(summarizeProgress(events(plan)).job).toMatchObject({ tasksPlanned: 3, tasksStarted: 0 });
  const result = summarizeProgress(
    events(
      plan,
      start("alpha"),
      gate(false, 1),
      { type: "retry", taskId: "alpha", attempt: 1, reason: "gates" },
      start("alpha", 2),
      { type: "task_end", taskId: "gamma", status: "cancelled", attempts: 0 },
    ),
  );
  expect(result.job).toMatchObject({ tasksPlanned: 3, tasksStarted: 1, tasksEnded: 1 });
  expect(result.tasks.map(({ taskId }) => taskId)).toEqual(["alpha", "gamma"]);
});

it("lists each page once: as a source, as opened or as refused", () => {
  const page = (url: string, ok: boolean, taskId = "alpha") => ({
    type: "web_page",
    taskId,
    attempt: 1,
    url,
    hops: [{ host: "docs.example.com", contacted: true }],
    ok,
    ...(ok
      ? { finalUrl: url, mediaType: "text/html", chars: 900 }
      : { problem: { code: "http", message: "404" } }),
  });
  const via = (url: string) => ({ type: "web", tool: "read", url });
  const recorded = {
    type: "source_recorded",
    taskId: "alpha",
    node: "alpha",
    recordId: "source-one",
    via: via("https://docs.example.com/used"),
    hash: `sha256:${"a".repeat(64)}`,
    normalization: 1,
  };
  const checked = (url: string, result: string) => ({
    type: "page_checked",
    taskId: "alpha",
    attempt: 1,
    via: via(url),
    hosts: ["docs.example.com"],
    result,
  });
  const { tasks, job } = summarizeProgress(
    events(
      start("alpha"),
      page("https://docs.example.com/used", true),
      page("https://docs.example.com/read", true),
      page("https://docs.example.com/read", true),
      page("https://docs.example.com/later", false),
      checked("https://docs.example.com/later", "readable"),
      checked("https://docs.example.com/closed", "refused"),
      page("https://docs.example.com/unknown", true, "beta"),
      recorded,
      { ...recorded, recordId: "source-two" },
    ),
  );
  expect(tasks).toMatchObject([
    {
      state: "running",
      sources: [via("https://docs.example.com/used")],
      opened: ["https://docs.example.com/read", "https://docs.example.com/later"],
      refused: ["https://docs.example.com/closed"],
    },
  ]);
  expect(job).toMatchObject({ tasksPlanned: 1, tasksEnded: 0, commits: 0 });
});

it("keeps exhausted errors and skipped tasks", () => {
  const error = { code: "gates_failed", message: "The gate failed" };
  const result = summarizeProgress(
    events(
      start("alpha"),
      gate(false, 1),
      usage("alpha", 0.25),
      { type: "task_end", taskId: "alpha", status: "failed", error },
      { type: "task_end", taskId: "beta", status: "skipped", attempts: 0 },
      { type: "job_end", status: "failed", exitCode: 1, commits: 0, costUsd: 0.3 },
    ),
  );
  expect(result.tasks).toMatchObject([
    { state: "failed", error, lastGate: { ok: false, diagnostics: [{ code: "broken" }] } },
    { state: "skipped", attempt: 0 },
  ]);
  expect(result.job).toMatchObject({ end: { status: "failed", exitCode: 1 } });
});

it("ignores stale, unknown and out-of-order updates", () => {
  const [first, second, third, fourth] = events(
    start("alpha"),
    usage("unknown", 10),
    start("alpha", 2),
    gate(false, 1),
  );
  if (!first || !second || !third || !fourth) throw new Error("Missing fixture events");
  expect(summarizeProgress([first, third, second, fourth])).toMatchObject({
    tasks: [{ taskId: "alpha", attempt: 2, state: "running" }],
  });
  expect(summarizeProgress([]).tasks).toEqual([]);
});
