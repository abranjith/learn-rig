// @module-tag git
import { afterEach, beforeEach, expect, it } from "vitest";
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
