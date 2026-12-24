// @module-tag git
import { readFileSync } from "node:fs";
import { parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it } from "vitest";
import { jobLogPath } from "../../src/job/log.js";
import { runJob } from "../../src/pipeline/job.js";
import { createSpendingLimit } from "../../src/pipeline/spending.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  testEnv,
  testPoolOp,
  usageEvent,
  workspaceAgent,
} from "../helpers/test-ops.js";

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("swimming-mini");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const fail = (costUsd: number) =>
  workspaceAgent(() => [
    usageEvent(costUsd),
    { type: "error", code: "max_turns", message: "turn limit", retryable: false },
  ]);
const nodes = ["one", "two", "three", "four", "five", "six"];
const run = (concurrency: number, max: number, costUsd: number) => {
  const spending = createSpendingLimit(max);
  const adapter = fail(costUsd);
  const options = { concurrency, maxBudgetUsd: 1, spending };
  return runJob(testPoolOp, temp.rigDir, { nodes }, options, testEnv(temp, dirs, { adapter })).then(
    (result) => ({ result, spending, runs: adapter.calls.length }),
  );
};

it.each([1, 3])(
  "never passes the limit with %i tasks at once",
  async (concurrency) => {
    const { result, spending, runs } = await run(concurrency, 3, 1);
    expect(result.stop).toMatchObject({ code: "spending_limit" });
    expect(runs).toBe(3);
    expect(spending.spent).toBeCloseTo(3);
    expect(result.tasks.filter((t) => t.status === "cancelled")).toHaveLength(3);
  },
  60_000,
);

it("starts a waiting task when others used less than they reserved", async () => {
  // Only two budgets fit at a time, but every task costs little.
  const { result, spending, runs } = await run(3, 2, 0.1);
  expect(result.stop).toBeUndefined();
  expect(runs).toBe(6);
  expect(spending.spent).toBeCloseTo(0.6);
}, 60_000);

it("fits amounts that add up to the limit exactly", () => {
  const spending = createSpendingLimit(0.3);
  expect(spending.reserve(0.1)).toBe(true);
  expect(spending.reserve(0.2)).toBe(true);
  expect(spending.reserve(0.01)).toBe(false);
  spending.settle(0.2, 0.05);
  expect(spending.reserve(0.15)).toBe(true);
  expect(spending.spent).toBeCloseTo(0.05);
});

it("a shrinking limit gives a task that runs alone what is left", () => {
  const spending = createSpendingLimit(5, { shrink: true });
  expect(spending.fit?.(3)).toBe(3);
  expect(spending.reserve(3)).toBe(true);
  // Another task still runs and may use less, so this one waits for a whole budget.
  expect(spending.fit?.(3)).toBe(3);
  expect(spending.reserve(3)).toBe(false);
  spending.settle(3, 2.5);
  expect(spending.fit?.(3)).toBeCloseTo(2.5);
  expect(spending.reserve(2.5)).toBe(true);
  spending.settle(2.5, 2.495);
  // Less than an attempt needs is no budget.
  expect(spending.reserve(spending.fit?.(3) ?? 0)).toBe(false);
});

it.each([1, 3])(
  "a shrinking limit is used to its end, and never passed, with %i tasks at once",
  async (concurrency) => {
    const spending = createSpendingLimit(2.5, { shrink: true });
    const adapter = fail(0.5);
    const options = { concurrency, maxBudgetUsd: 1, spending };
    const env = testEnv(temp, dirs, { adapter });
    const result = await runJob(testPoolOp, temp.rigDir, { nodes }, options, env);
    expect(adapter.calls).toHaveLength(5);
    expect(spending.spent).toBeCloseTo(2.5);
    expect(result).toMatchObject({ status: "failed", stop: { code: "spending_limit" } });
    const last = readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8");
    const ends = parseJobLog(last).events.filter((event) => event.type === "task_end");
    expect(ends.filter(({ error }) => error?.code === "budget_exceeded")).toHaveLength(1);
  },
  60_000,
);

it("a first task gets a limit that is smaller than its budget", async () => {
  const spending = createSpendingLimit(0.4, { shrink: true });
  const adapter = fail(0.1);
  const options = { concurrency: 1, maxBudgetUsd: 3, spending };
  await runJob(
    testPoolOp,
    temp.rigDir,
    { nodes: ["one"] },
    options,
    testEnv(temp, dirs, { adapter }),
  );
  expect(adapter.calls[0]?.maxBudgetUsd).toBeCloseTo(0.4);
}, 60_000);
