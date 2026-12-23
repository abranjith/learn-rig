// @module-tag git
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBuild } from "../../src/build/run.js";
import { revertOp } from "../../src/ops/revert.js";
import { runJob } from "../../src/pipeline/job.js";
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
import { type JobDirs, makeJobDirs, testWriteOp } from "../helpers/test-ops.js";

const _writeOp = { ...testWriteOp, writesAnyNode: true };
let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp?.cleanup();
  await dirs.cleanup();
});

const env = () => buildEnv(temp, dirs, courseAgent());
const undo = (job: string) => runJob(revertOp, temp.rigDir, { job }, {}, env());
const head = () => temp.git("rev-parse", "HEAD");
const count = async () => Number(await temp.git("rev-list", "--count", "HEAD"));
async function built(options?: CourseOptions, approve = false) {
  temp = await makeCourse(options);
  const before = await head();
  const result = await runBuild(buildInput(temp, { approve }), env());
  expect(result.reason).toBe("complete");
  const id = result.buildId ?? "";
  const parts = ofType(eventsOf(dirs, id), "part_start").map((e) => e.childJobId);
  return { before, id, parts };
}

describe("undoing a build", { timeout: 90_000 }, () => {
  it("undoes the whole build in one commit, and the undo can be undone", async () => {
    const { before, id } = await built();
    const after = await head();
    const commits = await count();
    const result = await undo(id);
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(await count()).toBe(commits + 1);
    expect(await temp.git("diff", before, "HEAD")).toBe("");
    expect(await temp.git("log", "-1", "--format=%B")).toContain(`Rig-Reverts: ${id}`);
    await expect(undo(id)).rejects.toThrow("already reverted");
    expect(await undo(result.jobId)).toMatchObject({ commits: 1 });
    expect(await temp.git("diff", after, "HEAD")).toBe("");
    expect(await undo(id)).toMatchObject({ commits: 1 });
    expect(await temp.git("diff", before, "HEAD")).toBe("");
  });

  it("undoes parts from the newest back, and the rest with the build", async () => {
    const { before, id, parts } = await built();
    const [overviews = "", deeper = "", reviews = ""] = parts;
    const at = await head();
    const error = await undo(overviews).catch((cause: Error) => cause);
    expect(String(error)).toContain(`rig revert ${deeper}`);
    expect(String(error)).toContain(`rig revert ${id}`);
    expect(await head()).toBe(at);
    expect(await undo(reviews)).toMatchObject({ commits: 1 });
    expect(await undo(deeper)).toMatchObject({ commits: 1 });
    expect(await undo(id)).toMatchObject({ commits: 1 });
    expect(await temp.git("diff", before, "HEAD")).toBe("");
    await expect(undo(overviews)).rejects.toThrow("already reverted");
  });
});
