// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

const CHANGES = `pendingChangeSet:
  note: More
  changes:
    - type: add-track
      track:
        id: more
        title: More
        nodes:
          - { id: more-overview, title: More at a glance, role: overview }
          - { id: topic-c, title: Topic c }
          - { id: more-boss, title: More review, role: boss }
    - type: add-phase
      phase: { id: more-reviews, title: Reviews of more, op: assess, args: { what: scenarios, tracks: [more] } }
`;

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

  it("--approve applies waiting changes, then writes the new part and the reopened one", async () => {
    await course({ contract: "^1.4.0" });
    const agent = courseAgent();
    const env = buildEnv(temp, dirs, agent);
    expect(await runBuild(buildInput(temp), env)).toMatchObject({ reason: "complete" });
    const path = join(temp.rigDir, "curriculum.yaml");
    writeFileSync(path, `${readFileSync(path, "utf8")}${CHANGES}`);
    await temp.git("commit", "-qam", "changes");

    // Without the flag they keep waiting, and nothing is left to write.
    expect(await runBuild(buildInput(temp), env)).toMatchObject({ buildId: null, commits: 0 });
    const written = agent.work.length;
    const result = await runBuild(buildInput(temp, { approve: true }), env);
    expect(result).toMatchObject({ reason: "complete", failed: [], warnings: [] });
    expect(agent.work.slice(written).sort()).toEqual([
      "challenge",
      "more-overview/L0",
      "topic-c/L0",
      "topic-c/L1",
    ]);
    expect(result.parts.map(({ id, state }) => [id, state])).toContainEqual([
      "more-reviews",
      "done",
    ]);
    expect(await temp.git("log", "--format=%s")).toContain("rig approve: change set (2 changes)");
  });

  it("--approve stops when the changes aren't ready", async () => {
    await course({ contract: "^1.4.0" });
    const path = join(temp.rigDir, "curriculum.yaml");
    writeFileSync(path, `${readFileSync(path, "utf8")}${CHANGES}  sources: []\n`);
    await temp.git("commit", "-qam", "changes");
    const agent = courseAgent();
    const result = await runBuild(buildInput(temp, { approve: true }), buildEnv(temp, dirs, agent));
    expect(result).toMatchObject({ state: "stopped", reason: "approval_failed", exitCode: 3 });
    expect(result.message).toContain("no source was found for");
    expect(agent.work).toEqual([]);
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
