import { expect, it } from "vitest";
import {
  initialWorkState,
  type JobLogEvent,
  jobLogEventSchema,
  parseWorkScope,
  reduceWork,
  type WorkState,
  workNow,
} from "../../src/index.js";

const hash = `sha256:${"0".repeat(64)}`;
let seq = 0;
function event(data: object): JobLogEvent {
  return jobLogEventSchema.parse({
    v: 1,
    jobId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    at: "2026-12-23T00:00:00.000Z",
    seq: seq++,
    ...data,
  });
}
const run = (events: readonly JobLogEvent[], from: WorkState = initialWorkState) =>
  events.reduce(reduceWork, from);
const start = (taskId = "one", attempt = 1) =>
  event({ type: "task_start", taskId, scope: `node:${taskId}/L0`, attempt });
const agent = (data: object, taskId = "one") =>
  event({ type: "agent_event", taskId, attempt: 1, event: { seq: 0, ...data } });
const tool = (ref: object, taskId?: string) =>
  agent({ type: "tool_call", id: "a", tool: ref, input: {} }, taskId);
const usage = () =>
  event({
    type: "usage",
    taskId: "one",
    attempt: 1,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
const gate = (ok: boolean) =>
  event({
    type: "gate_result",
    taskId: "one",
    attempt: 1,
    ok,
    errors: 0,
    warnings: 0,
    diagnostics: [],
  });
const reading = () => tool({ kind: "web_fetch", url: "https://docs.example.org/a?b=c" });

it.each([
  ["a first start", () => [], { action: "writing" }],
  ["a page", () => [reading()], { action: "reading", site: "docs.example.org" }],
  ["a bad address", () => [tool({ kind: "web_fetch", url: "nowhere" })], { action: "reading" }],
  ["no address", () => [tool({ kind: "web_fetch" })], { action: "reading" }],
  ["a file", () => [reading(), tool({ kind: "file_read" })], { action: "reading" }],
  [
    "a private source",
    () => [reading(), tool({ kind: "mcp", server: "notes", tool: "read" })],
    { action: "reading" },
  ],
  ["a search", () => [reading(), tool({ kind: "web_search" })], { action: "reading" }],
  ["a written file", () => [reading(), tool({ kind: "file_write" })], { action: "writing" }],
  [
    "a structured answer",
    () => [reading(), agent({ type: "structured_output", value: {} })],
    { action: "writing" },
  ],
  ["usage", () => [reading(), usage()], { action: "checking" }],
  [
    "new ids",
    () => [event({ type: "ids_assigned", taskId: "one", attempt: 1, assignments: [] })],
    { action: "checking" },
  ],
  [
    "a recorded source",
    () => [
      event({
        type: "source_recorded",
        taskId: "one",
        node: "one",
        recordId: "s1",
        via: { type: "web", tool: "web", url: "https://docs.example.org/a" },
        hash,
        normalization: 1,
      }),
    ],
    { action: "checking" },
  ],
  [
    "a source that wasn't recorded",
    () => [
      event({
        type: "source_unrecorded",
        taskId: "one",
        node: "one",
        recordId: "s1",
        reason: "Gone",
      }),
    ],
    { action: "checking" },
  ],
  ["passed checks", () => [gate(true)], { action: "saving" }],
  ["failed checks", () => [usage(), gate(false)], { action: "checking" }],
  [
    "a retry",
    () => [reading(), event({ type: "retry", taskId: "one", attempt: 1, reason: "gates" })],
    { action: "retrying" },
  ],
  ["a second attempt", () => [start("one", 2)], { action: "retrying" }],
  [
    "an unknown tool",
    () => [reading(), tool({ kind: "other", name: "x" })],
    { site: "docs.example.org" },
  ],
  [
    "a tool without a shape",
    () => [agent({ type: "tool_call", tool: null })],
    { action: "writing" },
  ],
  ["plain text", () => [agent({ type: "text", text: "Hello" })], { action: "writing" }],
] as const)("after %s", (_name, events, expected) => {
  const now = workNow(run([start(), ...events()]));
  expect(now).toMatchObject({ scope: "node:one/L0", node: "one", level: "L0", others: 0 });
  expect(now).toMatchObject(expected);
  if (!("site" in expected)) expect(now).not.toHaveProperty("site");
});

it("follows two tasks and shows the one that changed last", () => {
  const both = run([start("one"), start("two"), reading()]);
  expect(workNow(both)).toMatchObject({ node: "one", action: "reading", others: 1 });
  expect(workNow(run([tool({ kind: "file_read" }, "two")], both))).toMatchObject({ node: "two" });
});

it("keeps the planned tasks and counts a retried task once", () => {
  const state = run([
    event({
      type: "job_plan",
      tasks: ["one", "two"].map((taskId) => ({ taskId, scope: `node:${taskId}/L0` })),
    }),
    start(),
    event({ type: "retry", taskId: "one", attempt: 1, reason: "gates" }),
    start("one", 2),
  ]);
  expect(state.planned).toEqual(["one", "two"]);
  expect(state.running.size).toBe(1);
  const error = { code: "gates", message: "No" };
  const ended = run([event({ type: "task_end", taskId: "one", status: "failed", error })], state);
  expect(ended.running.size).toBe(0);
  expect(workNow(ended)).toBeUndefined();
  expect(ended.ended.get("one")).toEqual({
    scope: "node:one/L0",
    status: "failed",
    code: "gates",
    at: "2026-12-23T00:00:00.000Z",
  });
});

it("ignores events it has seen, unknown tasks, and work after the job's end", () => {
  const first = start();
  const state = run([first, reading()]);
  expect(reduceWork(state, first)).toBe(state);
  expect(reduceWork(state, { ...usage(), seq: state.lastSeq })).toBe(state);
  expect(workNow(run([tool({ kind: "file_read" }, "stranger")]))).toBeUndefined();
  const end = event({ type: "job_end", status: "cancelled", exitCode: 1, commits: 0, costUsd: 0 });
  expect(workNow(run([end], state))).toBeUndefined();
});

it.each([
  ["node:x/L0", { node: "x", level: "L0" }],
  ["node:x/L0/bridges", { node: "x", level: "L0" }],
  ["node:x/L0/quiz", { node: "x", level: "L0" }],
  ["node:x/cards", { node: "x" }],
  ["node:x/scenarios", { node: "x" }],
  ["node:x/refresh", { node: "x" }],
  ["node:x", {}],
  ["node:x/other", {}],
  ["curriculum", {}],
  ["rig", {}],
  ["", {}],
])("reads the scope %s", (scope, expected) => {
  expect(parseWorkScope(scope)).toEqual(expected);
});
