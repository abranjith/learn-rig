// @module-tag git
import { readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBuild } from "../../src/build/run.js";
import {
  buildEnv,
  buildInput,
  type CourseOptions,
  courseAgent,
  eventsOf,
  makeCourse,
  ofType,
} from "../helpers/build-course.js";
import type { TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs } from "../helpers/test-ops.js";

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp?.cleanup();
  await dirs.cleanup();
});
const course = async (options?: CourseOptions) => {
  temp = await makeCourse(options);
};

describe("pausing after a part", { timeout: 90_000 }, () => {
  /** The pause switch as a file would hold it. */
  function switches(initial?: boolean) {
    let value = initial;
    const calls: string[] = [];
    return {
      calls,
      set: (next: boolean | undefined) => {
        value = next;
      },
      control: {
        async create(id: string, control: { pauseAfterPart: boolean }) {
          calls.push(`create ${id}`);
          value ??= control.pauseAfterPart;
        },
        read: async () => (value === undefined ? undefined : { pauseAfterPart: value }),
        async remove(id: string) {
          calls.push(`remove ${id}`);
        },
      },
    };
  }

  it("pauses with the flag, goes on in the next build, and finishes after the last part", async () => {
    await course();
    const agent = courseAgent();
    const { control, calls } = switches();
    const env = buildEnv(temp, dirs, agent, { control });
    const input = buildInput(temp, { pauseAfterPart: true });
    const first = await runBuild(input, env);
    expect(first).toMatchObject({ state: "paused", reason: "review", exitCode: 0, commits: 3 });
    expect(first.message).toContain("rig build small-course --pause-after-part");
    expect(calls).toEqual([`create ${first.buildId}`, `remove ${first.buildId}`]);
    expect(eventsOf(dirs, first.buildId).at(-1)).toMatchObject({ status: "succeeded" });
    expect(readdirSync(dirs.locksDir)).toEqual([]);
    const second = await runBuild(input, env);
    expect(second).toMatchObject({ reason: "review", commits: 2 });
    expect(ofType(eventsOf(dirs, second.buildId), "part_start")[0]?.part).toBe("deeper");
    expect(await runBuild(input, env)).toMatchObject({ reason: "complete", commits: 1 });
  });

  it.each([
    ["on during part 1", [true], "review", 3],
    ["on and off again during part 1", [true, false], "complete", 6],
    ["and the file is gone", [undefined], "complete", 6],
  ] as const)("reads the switch after each part: %s", async (_name, values, reason, commits) => {
    await course();
    const pause = switches();
    const agent = courseAgent((_work, run) => {
      if (run <= values.length) pause.set(values[run - 1]);
      return undefined;
    });
    const env = buildEnv(temp, dirs, agent, { control: pause.control });
    expect(await runBuild(buildInput(temp), env)).toMatchObject({ reason, commits });
  });
});

describe("a spending limit for the build", { timeout: 90_000 }, () => {
  it("is shared by the parts, is never passed, and starts again next time", async () => {
    await course();
    const agent = courseAgent(undefined, 0.5);
    const env = buildEnv(temp, dirs, agent);
    const input = buildInput(temp, { maxTotalUsd: 3 }, { maxBudgetUsd: 1 });
    const first = await runBuild(input, env);
    // After $2.50 a sixth task could still use $1.
    expect(first).toMatchObject({ state: "paused", reason: "spending_limit", exitCode: 0 });
    expect(first.commits).toBe(5);
    expect(first.costUsd).toBeCloseTo(2.5);
    expect(first.message).toMatch(/\$2\.50 of its \$3\.00.*new limit/s);
    expect(await runBuild(input, env)).toMatchObject({ reason: "complete", commits: 1 });
  });

  it.each([0, -1, Number.NaN, 0.5])("refuses %s before writing a log", async (maxTotalUsd) => {
    await course();
    const input = buildInput(temp, { maxTotalUsd }, { maxBudgetUsd: 1 });
    await expect(runBuild(input, buildEnv(temp, dirs, courseAgent()))).rejects.toMatchObject({
      exitCode: 2,
      ...(maxTotalUsd === 0.5
        ? { message: expect.stringContaining("--max-budget-usd") }
        : { message: expect.stringContaining("positive") }),
    });
    expect(readdirSync(dirs.jobsDir)).toEqual([]);
    expect(readdirSync(dirs.locksDir)).toEqual([]);
  });
});
