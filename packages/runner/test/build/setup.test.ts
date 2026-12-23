import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBuild } from "../../src/build/run.js";
import {
  buildEnv,
  buildInput,
  type CourseOptions,
  courseAgent,
  eventsOf,
  failure,
  makeCourse,
  ofType,
  plannedPage,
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

describe("before the first part", { timeout: 90_000 }, () => {
  it("approves a proposed course and raises its range once, outside the undo group", async () => {
    await course({ status: "proposed", contract: "^1.2.0" });
    const agent = courseAgent();
    const env = buildEnv(temp, dirs, agent);
    const input = buildInput(temp, { approve: true });
    const result = await runBuild(input, env);
    expect(result).toMatchObject({ reason: "complete", commits: 8 });
    const log = await temp.git(
      "log",
      "--reverse",
      "--format=%(trailers:key=Rig-Op,valueonly,separator=)%x20%(trailers:key=Rig-Parent,valueonly,separator=)",
    );
    const [, approve, range, lesson] = log.split("\n");
    expect(approve?.trim()).toBe("approve");
    expect(range?.trim()).toBe("plan-edit");
    expect(lesson).toBe(`author ${result.buildId}`);
    const again = await runBuild(input, env);
    expect(again).toMatchObject({ buildId: null, commits: 0 });
    expect(again.warnings.join()).toContain("already approved");
  });

  it("checks only pages opened over seven days ago, for topics with lessons to write", async () => {
    await course({
      files: {
        "nodes/topic-a/sources.yaml": plannedPage("six-days", "2026-12-18T00:00:00Z"),
        "nodes/topic-b/sources.yaml": plannedPage("eight-days", "2026-12-16T00:00:00Z"),
      },
    });
    const agent = courseAgent(() => failure());
    const opened: string[] = [];
    const env = buildEnv(temp, dirs, agent, {
      openPage: async (url) => {
        opened.push(url);
        return { hops: [], problem: { code: "not_found", message: "the page is gone" } };
      },
    });
    const result = await runBuild(buildInput(temp), env);
    expect(opened).toEqual(["https://example.org/eight-days"]);
    expect(result.warnings.join()).toContain("topic-b");
    expect(agent.work.length).toBeGreaterThan(0);
    expect(ofType(eventsOf(dirs, result.buildId), "page_checked")).toMatchObject([
      { topic: "topic-b", result: "refused" },
    ]);
  });
});
