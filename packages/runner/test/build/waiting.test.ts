// @module-tag git
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBuild } from "../../src/build/run.js";
import { acquireLock } from "../../src/locks/lock-file.js";
import { planEditOp } from "../../src/ops/plan-edit.js";
import { runJob } from "../../src/pipeline/job.js";
import {
  buildEnv,
  buildInput,
  COURSE_UUID,
  courseAgent,
  eventsOf,
  failure,
  fakeTime,
  makeCourse,
  ofType,
  usageLimit,
  writeFiles,
} from "../helpers/build-course.js";
import type { TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs } from "../helpers/test-ops.js";

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  dirs = await makeJobDirs();
  temp = await makeCourse();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const states = (id: string | null) =>
  ofType(eventsOf(dirs, id), "build_state").map(({ state, reason }) =>
    reason ? `${state} ${reason}` : state,
  );
const IN_AN_HOUR = "2026-12-24T01:00:00.000Z";

describe("a usage limit", { timeout: 90_000 }, () => {
  it("waits for the known reset, then goes on without repeating lessons or failures", async () => {
    const time = fakeTime();
    const agent = courseAgent((work, run) =>
      work === "basics-overview/L0" ? failure() : run === 3 ? usageLimit(IN_AN_HOUR) : undefined,
    );
    const result = await runBuild(buildInput(temp), buildEnv(temp, dirs, agent, time));
    expect(agent.work).toEqual([
      "basics-overview/L0",
      "topic-a/L0",
      "topic-b/L0",
      "topic-b/L0",
      "topic-a/L1",
      "topic-b/L1",
      "challenge",
    ]);
    expect(result).toMatchObject({ reason: "incomplete", commits: 5 });
    expect(result.failed.map((p) => p.node)).toEqual(["basics-overview"]);
    expect(states(result.buildId)).toEqual([
      "running",
      "waiting usage_limit",
      "running",
      "finished incomplete",
    ]);
    const events = eventsOf(dirs, result.buildId);
    expect(ofType(events, "build_state")[1]?.continuesAt).toBe(IN_AN_HOUR);
    const [interrupted, whole] = ofType(events, "part_end");
    expect(interrupted).toMatchObject({ part: "overviews", status: "interrupted", done: 1 });
    expect(whole).toMatchObject({ part: "overviews", status: "incomplete", done: 2 });
    expect(whole?.jobs).toHaveLength(2);
    expect(whole?.failed).toHaveLength(1);
    expect(time.clock().toISOString()).toBe(IN_AN_HOUR);
    expect(Math.max(...time.sleeps)).toBe(30_000);
  });

  it("pauses when the end isn't known", async () => {
    const agent = courseAgent((_work, run) => (run === 2 ? usageLimit() : undefined));
    const time = fakeTime();
    const result = await runBuild(buildInput(temp), buildEnv(temp, dirs, agent, time));
    expect(result).toMatchObject({ state: "paused", reason: "usage_limit", exitCode: 0 });
    expect(result.message).toContain("rig build small-course");
    expect(time.sleeps).toEqual([]);
  });

  it("waits a minute for a past reset, and pauses at the third limit without a commit", async () => {
    const time = fakeTime();
    const agent = courseAgent(() => usageLimit("2026-12-23T00:00:00.000Z"));
    const result = await runBuild(buildInput(temp), buildEnv(temp, dirs, agent, time));
    expect(result).toMatchObject({ state: "paused", reason: "usage_limit" });
    expect(agent.work).toHaveLength(3);
    expect(time.sleeps).toEqual([30_000, 30_000, 30_000, 30_000]);
  });

  it("goes on at once when the clock jumped past the reset", async () => {
    const time = fakeTime();
    time.onSleep(() => time.advance(2 * 3_600_000));
    const agent = courseAgent((_work, run) => (run === 1 ? usageLimit(IN_AN_HOUR) : undefined));
    const result = await runBuild(buildInput(temp), buildEnv(temp, dirs, agent, time));
    expect(result.reason).toBe("complete");
    expect(time.sleeps).toHaveLength(1);
  });

  it("follows plan edits made while it waits", async () => {
    const time = fakeTime();
    const agent = courseAgent((_work, run) => (run === 1 ? usageLimit(IN_AN_HOUR) : undefined));
    const env = buildEnv(temp, dirs, agent, time);
    time.onSleep(async (count) => {
      if (count !== 1) return;
      const edits = [{ type: "order-parts", parts: ["overviews", "reviews", "deeper"] }];
      const edit = await runJob(planEditOp, temp.rigDir, { edits }, {}, env);
      expect(edit).toMatchObject({ exitCode: 0, commits: 1 });
      // On an approved course a topic leaves by being retired.
      const outline = readFileSync(join(temp.rigDir, "curriculum.yaml"), "utf8");
      writeFiles(temp.rigDir, {
        "curriculum.yaml": outline.replace(/(id: topic-a.*role: concept)/, "$1, retired: true"),
      });
      await temp.git("commit", "-qam", "retire a topic");
    });
    const result = await runBuild(buildInput(temp), env);
    expect(result).toMatchObject({ reason: "complete", message: "Every part is done" });
    expect(agent.work).toEqual([
      "basics-overview/L0",
      "basics-overview/L0",
      "topic-b/L0",
      "challenge",
      "topic-b/L1",
    ]);
    const plans = ofType(eventsOf(dirs, result.buildId), "build_plan");
    expect(plans.map((e) => e.totals.lessons.total)).toEqual([5, 3]);
  });

  it("ends as cancelled within one step", async () => {
    const stop = new AbortController();
    const time = fakeTime();
    time.onSleep(() => stop.abort());
    const agent = courseAgent(() => usageLimit(IN_AN_HOUR));
    const env = buildEnv(temp, dirs, agent, { ...time, signal: stop.signal });
    const result = await runBuild(buildInput(temp), env);
    expect(result).toMatchObject({ state: "stopped", reason: "cancelled", exitCode: 1 });
    expect(time.sleeps).toHaveLength(1);
  });
});

describe("another job in the course", { timeout: 90_000 }, () => {
  const holdCourse = () =>
    acquireLock(join(dirs.locksDir, `${COURSE_UUID}.lock`), {
      jobId: "01J00000000000000000000000",
      op: "plan-edit",
      startedAt: "2026-12-24T00:00:00.000Z",
    });

  it.each([false, true])(
    "waits until it is done, with uncommitted files: %s",
    async (uncommitted) => {
      const lock = await holdCourse();
      const time = fakeTime();
      const agent = courseAgent();
      const env = buildEnv(temp, dirs, agent, {
        ...time,
        onEvent(event) {
          // Preflight before the log must see a clean course.
          if (uncommitted && event.type === "build_plan")
            writeFiles(temp.rigDir, { "README.md": "half written" });
        },
      });
      time.onSleep(async (count) => {
        if (count !== 2) return;
        if (uncommitted) {
          await temp.git("add", "-A");
          await temp.git("commit", "-qm", "the other job");
        }
        await lock.release();
      });
      const result = await runBuild(buildInput(temp), env);
      expect(result).toMatchObject({ reason: "complete", commits: 6 });
      expect(time.sleeps).toEqual([5_000, 5_000]);
      expect(states(result.buildId)).toEqual([
        "running",
        "waiting course_busy",
        "running",
        "finished complete",
      ]);
      const events = eventsOf(dirs, result.buildId);
      expect(ofType(events, "part_start")).toHaveLength(3);
      expect(ofType(events, "build_state")[1]?.continuesAt).toBeUndefined();
    },
  );

  it("can be cancelled while it waits", async () => {
    const lock = await holdCourse();
    const stop = new AbortController();
    const time = fakeTime();
    time.onSleep(() => stop.abort());
    const env = buildEnv(temp, dirs, courseAgent(), { ...time, signal: stop.signal });
    expect(await runBuild(buildInput(temp), env)).toMatchObject({ reason: "cancelled" });
    await lock.release();
  });
});
