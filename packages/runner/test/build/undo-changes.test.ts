// @module-tag git
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBuild } from "../../src/build/run.js";
import { inspectRepo } from "../../src/git/repo.js";
import { planEditOp } from "../../src/ops/plan-edit.js";
import { earlierBuildToUndo, locateRevertRig, revertOp } from "../../src/ops/revert.js";
import { runJob } from "../../src/pipeline/job.js";
import { runParentJob } from "../../src/pipeline/parent-job.js";
import {
  buildEnv,
  buildInput,
  type CourseOptions,
  courseAgent,
  eventsOf,
  makeCourse,
  ofType,
  plannedPage,
  writeFiles,
} from "../helpers/build-course.js";
import type { TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, testWriteOp } from "../helpers/test-ops.js";

const writeOp = { ...testWriteOp, writesAnyNode: true };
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
const _count = async () => Number(await temp.git("rev-list", "--count", "HEAD"));
async function built(options?: CourseOptions, approve = false) {
  temp = await makeCourse(options);
  const before = await head();
  const result = await runBuild(buildInput(temp, { approve }), env());
  expect(result.reason).toBe("complete");
  const id = result.buildId ?? "";
  const parts = ofType(eventsOf(dirs, id), "part_start").map((e) => e.childJobId);
  return { before, id, parts };
}

describe("undoing a build after other changes", { timeout: 90_000 }, () => {
  it("leaves the approval and the raised range alone", async () => {
    const { id } = await built({ status: "proposed", contract: "^1.2.0" }, true);
    const setup = await temp.git("rev-parse", "HEAD~6");
    expect(await undo(id)).toMatchObject({ commits: 1 });
    expect(await temp.git("diff", setup, "HEAD")).toBe("");
    expect(await temp.git("show", "HEAD:curriculum.yaml")).toContain("status: approved");
    expect(await temp.git("show", "HEAD:rig.yaml")).toContain("^1.3.0");
  });

  it("is refused after a commit by hand on one of its files", async () => {
    const { id } = await built();
    writeFiles(temp.rigDir, { "nodes/topic-a/L0.md": "mine\n" });
    await temp.git("commit", "-qam", "my own words");
    const at = await head();
    await expect(undo(id)).rejects.toThrow("my own words");
    expect(await head()).toBe(at);
  });

  it("is refused after a later job rewrote a lesson, naming that job", async () => {
    const { id } = await built();
    const text = await temp.git("show", "HEAD:nodes/topic-a/L0.md");
    const writes = { "nodes/topic-a/L0.md": `${text.replace("Explanation 1", "Example 1")}\n` };
    const later = await runJob(writeOp, temp.rigDir, { writes }, {}, env());
    expect(later.commits).toBe(1);
    await expect(undo(id)).rejects.toThrow(`rig revert ${later.jobId}`);
  });

  it("keeps a plan edit made between two parts, before the file was first written", async () => {
    temp = await makeCourse({
      files: { "nodes/topic-b/sources.yaml": plannedPage("page-b", "2026-12-23T00:00:00Z") },
    });
    const paused = await runBuild(buildInput(temp, { pauseAfterPart: true }), env());
    const edits = [{ type: "order-parts", parts: ["overviews", "reviews", "deeper"] }];
    const edit = await runJob(planEditOp, temp.rigDir, { edits }, {}, env());
    expect(edit.commits).toBe(1);
    const manifest = await temp.git("show", "HEAD:rig.yaml");
    expect(await undo(paused.buildId ?? "")).toMatchObject({ commits: 1 });
    expect(await temp.git("show", "HEAD:rig.yaml")).toBe(manifest);
    expect(await temp.git("ls-files", "nodes")).toBe("nodes/topic-b/sources.yaml");
  });

  it("finds the earlier build that this one continued, while it has commits left", async () => {
    temp = await makeCourse();
    const input = buildInput(temp, { pauseAfterPart: true });
    const first = (await runBuild(input, env())).buildId ?? "";
    const second = (await runBuild(input, env())).buildId ?? "";
    await undo(second);
    const { repo } = await inspectRepo(temp.rigDir, { env: temp.env });
    if (!repo) throw new Error("no repo");
    const find = () => earlierBuildToUndo({ jobsDir: dirs.jobsDir, jobId: second, repo });
    expect(await find()).toBe(first);
    await undo(first);
    expect(await find()).toBeUndefined();
  });
});

describe("undoing a parent job", { timeout: 90_000 }, () => {
  it.each(["revise", "new"])("treats the jobs of rig %s by its kind", async (op) => {
    temp = await makeCourse();
    const before = await head();
    const parent = await runParentJob(
      { op, opVersion: "1.0.0", rigDir: temp.rigDir, logArgs: {} },
      env(),
      async (child) => {
        await child(writeOp, { writes: { "nodes/topic-a/sources.yaml": "records: []\n" } });
        await child(writeOp, { writes: { "nodes/topic-a/sources.yaml": "records: [] # two\n" } });
        return { status: "succeeded", value: null };
      },
    );
    const locate = locateRevertRig({
      jobsDir: dirs.jobsDir,
      jobId: parent.jobId,
      rigDir: temp.rigDir,
    });
    if (op === "new") {
      await expect(locate).rejects.toThrow("undone one at a time");
      return;
    }
    expect(await locate).toBe(temp.rigDir);
    expect(await undo(parent.jobId)).toMatchObject({ commits: 1 });
    expect(await temp.git("diff", before, "HEAD")).toBe("");
  });
});
