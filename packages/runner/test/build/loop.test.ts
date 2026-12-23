// @module-tag git
import { readdirSync, writeFileSync } from "node:fs";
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
  writeFiles,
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
const subjects = async () => (await temp.git("log", "--reverse", "--format=%s")).split("\n");
const ALL = [
  "basics-overview/L0",
  "topic-a/L0",
  "topic-b/L0",
  "topic-a/L1",
  "topic-b/L1",
  "challenge",
];

describe("the order of parts", { timeout: 90_000 }, () => {
  it("writes parts in rig.yaml order, in jobs that name the build", async () => {
    await course();
    const agent = courseAgent();
    const result = await runBuild(buildInput(temp), buildEnv(temp, dirs, agent));
    expect(result).toMatchObject({ reason: "complete", exitCode: 0, commits: 6 });
    expect(agent.work).toEqual(ALL);
    const events = eventsOf(dirs, result.buildId);
    expect(ofType(events, "part_start").map((e) => e.part)).toEqual([
      "overviews",
      "deeper",
      "reviews",
    ]);
    for (const { childJobId } of ofType(events, "part_start")) {
      expect(eventsOf(dirs, childJobId)[0]).toMatchObject({ parent: result.buildId });
    }
    expect(ofType(events, "build_plan")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ type: "job_end", status: "succeeded", commits: 6 });
    const parents = await temp.git("log", "-6", "--format=%(trailers:key=Rig-Parent,valueonly)");
    expect(parents.split("\n").filter(Boolean)).toEqual(Array(6).fill(result.buildId));
    expect(readdirSync(dirs.locksDir)).toEqual([]);
  });

  it("goes on after a failed lesson, lists what depends on it, and retries next time", async () => {
    await course();
    const agent = courseAgent((work, run) =>
      work === "topic-a/L0" && run < 4 ? failure() : undefined,
    );
    const env = buildEnv(temp, dirs, agent);
    const first = await runBuild(buildInput(temp), env);
    expect(first).toMatchObject({ reason: "incomplete", exitCode: 1, commits: 3 });
    expect(agent.work).toEqual(["basics-overview/L0", "topic-a/L0", "topic-b/L0", "topic-b/L1"]);
    expect(first.failed.map((p) => p.scope)).toEqual(["node:topic-a/L0"]);
    expect(first.skipped.map(({ node, code }) => [node, code])).toEqual([
      ["topic-a", "needs_lessons"],
      ["basics-boss", "needs_lessons"],
    ]);
    const ends = ofType(eventsOf(dirs, first.buildId), "part_end");
    expect(ends.map((e) => e.status)).toEqual(["incomplete", "incomplete", "skipped"]);

    const second = await runBuild(buildInput(temp), env);
    expect(second).toMatchObject({ reason: "complete", commits: 3, failed: [] });
    expect(agent.work.slice(4)).toEqual(["topic-a/L0", "topic-a/L1", "challenge"]);
    expect(ofType(eventsOf(dirs, second.buildId), "build_plan")[0]?.continues).toBe(first.buildId);
  });

  it("goes on after a crash between two commits without writing a lesson twice", async () => {
    await course();
    const agent = courseAgent();
    const env = buildEnv(temp, dirs, agent);
    let commits = 0;
    const crash = runBuild(buildInput(temp), {
      ...env,
      onEvent(event) {
        if (event.type === "commit" && ++commits === 2) throw new Error("crash");
      },
    });
    await expect(crash).rejects.toThrow("crash");
    const [name] = readdirSync(dirs.jobsDir).sort();
    const uuid = "5b0c2a54-0f0e-4c43-9d8a-6a5e0f6a7b11";
    // The lock a killed process leaves behind.
    writeFileSync(
      join(dirs.locksDir, `build-${uuid}.lock`),
      JSON.stringify({
        jobId: name?.slice(0, 26),
        op: "build",
        pid: 2 ** 22 + 1,
        hostname: (await import("node:os")).hostname(),
        startedAt: "2026-12-24T00:00:00.000Z",
      }),
    );
    const result = await runBuild(buildInput(temp), env);
    expect(result).toMatchObject({ reason: "complete", commits: 4 });
    expect((await subjects()).slice(1)).toHaveLength(6);
    expect(new Set((await subjects()).slice(1)).size).toBe(6);
    expect(ofType(eventsOf(dirs, result.buildId), "build_plan")[0]?.continues).toBe(
      name?.slice(0, 26),
    );
  });

  it("stops after five failures in a row, counted over two parts", async () => {
    const nodes = ["basics-overview", "topic-a", "topic-b", "topic-c", "topic-d", "basics-boss"];
    await course({
      files: {
        "curriculum.yaml": `status: approved\ntracks:\n  - id: basics\n    title: Basics\n    nodes:\n${nodes
          .map(
            (id) =>
              `      - { id: ${id}, title: ${id}, role: ${id === "basics-overview" ? "overview" : id === "basics-boss" ? "boss" : "concept"} }\n`,
          )
          .join("")}`,
      },
    });
    const agent = courseAgent((work) =>
      work === "basics-overview/L0" || work === "topic-a/L0" || work === "topic-b/L0"
        ? undefined
        : failure(),
    );
    // Two failures end part 1. The third and fourth end part 2, so a fifth needs another part.
    const result = await runBuild(buildInput(temp), buildEnv(temp, dirs, agent));
    expect(result).toMatchObject({ reason: "incomplete" });
    const again = courseAgent(() => failure());
    const stopped = await runBuild(buildInput(temp), {
      ...buildEnv(temp, dirs, again),
    });
    expect(stopped).toMatchObject({ reason: "incomplete" });
    expect(again.work).toHaveLength(4);
    await temp.git("rm", "-rq", "nodes/basics-overview", "nodes/topic-b");
    await temp.git("commit", "-qm", "remove two topics' lessons");
    const third = courseAgent(() => failure());
    const last = await runBuild(buildInput(temp), buildEnv(temp, dirs, third));
    expect(last).toMatchObject({ state: "stopped", reason: "repeated_failures", exitCode: 1 });
    expect(third.work).toHaveLength(5);
    expect(ofType(eventsOf(dirs, last.buildId), "part_start").map((e) => e.part)).toEqual([
      "overviews",
      "deeper",
    ]);
  });

  it("stops when uncommitted changes appear between two parts, and keeps its commits", async () => {
    await course();
    const agent = courseAgent();
    const result = await runBuild(buildInput(temp), {
      ...buildEnv(temp, dirs, agent),
      onEvent(event) {
        if (event.type === "job_end" && event.commits === 3)
          writeFiles(temp.rigDir, { "notes.txt": "mine" });
      },
    });
    expect(result).toMatchObject({ state: "stopped", reason: "not_ready", exitCode: 3 });
    expect(result).toMatchObject({ commits: 3 });
    expect(result.message).toContain("notes.txt");
    expect(agent.work).toEqual(ALL.slice(0, 3));
    expect(ofType(eventsOf(dirs, result.buildId), "part_end")).toHaveLength(1);
  });

  it("ends as cancelled when the user stops it during a part", async () => {
    await course();
    const stop = new AbortController();
    const agent = courseAgent((work) => {
      if (work === "topic-a/L0") stop.abort();
      return undefined;
    });
    const result = await runBuild(
      buildInput(temp),
      buildEnv(temp, dirs, agent, { signal: stop.signal }),
    );
    expect(result).toMatchObject({ state: "stopped", reason: "cancelled", exitCode: 1 });
    expect(eventsOf(dirs, result.buildId).at(-1)).toMatchObject({ status: "cancelled" });
    expect(readdirSync(dirs.locksDir)).toEqual([]);
  });
});
