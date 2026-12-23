// @module-tag git
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { inspectRepo, type Repo } from "../../src/git/repo.js";
import { getOp } from "../../src/ops/registry.js";
import { locateRevertRig, planRevert, revertOp } from "../../src/ops/revert.js";
import type { DeterministicOpDefinition, TaskPlan } from "../../src/ops/types.js";
import { PipelineError } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { fixtureFiles } from "../helpers/rigs.js";
import { LAYOUTS, makeTempRig, type RigLayout, type TempRig } from "../helpers/temp-repo.js";
import { followUp, type JobDirs, makeJobDirs, testEnv } from "../helpers/test-ops.js";

const EXHALE = "nodes/exhale-underwater/practice.yaml";
const SIDE = "nodes/side-breathing/practice.yaml";
const PROPOSAL = "proposals/practice-log.md";
const UNKNOWN_JOB = "01JFABCDEFGHJKMNPQRSTVWXYZ";

type Writes = Record<string, string | null>;

/** A deterministic op with one task (and so one commit) per node it writes, plus one for the rest. */
const touchOp: DeterministicOpDefinition<{ writes: Writes }> = {
  name: "test-touch",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: z.strictObject({ writes: z.record(z.string(), z.string().nullable()) }),
  requiresApproved: false,
  async planTasks(ctx) {
    const groups = new Map<string, Writes>();
    for (const [path, content] of Object.entries(ctx.args.writes)) {
      const parts = path.split("/");
      const key = parts[0] === "nodes" ? (parts[1] ?? "") : "";
      groups.set(key, { ...(groups.get(key) ?? {}), [path]: content });
    }
    return [...groups].map(
      ([node, writes]): TaskPlan => ({
        id: node === "" ? "rest" : node,
        scope: node === "" ? "rig" : `node:${node}`,
        nodes: node === "" ? [] : [node],
        data: writes,
      }),
    );
  },
  async apply(_ctx, task) {
    return { writes: task.data as Writes, message: `touch ${task.scope}` };
  },
};

/** Writes a whole rig into an empty folder, as `rig new` will. */
const createOp: DeterministicOpDefinition<{ writes: Writes }> = {
  ...touchOp,
  name: "test-create",
  requiresValidHead: false,
  writesAnyNode: true,
  async planTasks() {
    return [{ id: "create", scope: "rig", nodes: [] }];
  },
  async apply(ctx) {
    return { writes: ctx.args.writes, message: "create the rig" };
  },
};

let temp: TempRig;
let dirs: JobDirs;

async function setUp(layout: RigLayout = "own-repo", options = {}): Promise<void> {
  temp = await makeTempRig("swimming-mini", { layout, ...options });
}

beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp?.cleanup();
  await dirs.cleanup();
});

const rigPath = (t = temp) =>
  t.rigDir === t.repoRoot ? "" : t.rigDir.slice(t.repoRoot.length + 1).replaceAll("\\", "/");
/** The tree id of the rig folder at a commit ("" when the folder is absent there). */
async function rigTree(ref: string): Promise<string> {
  const path = rigPath();
  const out = await temp.git("ls-tree", "-d", ref, "--", path === "" ? "." : path);
  return path === "" ? (await temp.git("rev-parse", `${ref}^{tree}`)).trim() : out.trim();
}
const head = async () => (await temp.git("rev-parse", "HEAD")).trim();
const commitCount = async () => Number((await temp.git("rev-list", "--count", "HEAD")).trim());
const read = (path: string) => readFileSync(join(temp.rigDir, ...path.split("/")), "utf8");

async function touch(writes: Writes): Promise<string> {
  const result = await runJob(touchOp, temp.rigDir, { writes }, {}, testEnv(temp, dirs));
  expect(result).toMatchObject({ exitCode: 0 });
  return result.jobId;
}

async function revert(job: string, extra: Record<string, unknown> = {}) {
  return runJob(revertOp, temp.rigDir, { job, ...extra }, {}, testEnv(temp, dirs));
}

async function revertError(job: string): Promise<PipelineError> {
  const error = await revert(job).catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(PipelineError);
  return error as PipelineError;
}

async function userCommit(path: string, content: string | Uint8Array, message: string) {
  const file = join(temp.rigDir, ...path.split("/"));
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, content);
  await temp.git("add", "-A");
  await temp.git("commit", "-q", "-m", message);
}

/** A course that a job made, in the folder of a larger repository; returns the job's id. */
async function createRig(): Promise<string> {
  await setUp("parent-repo", { commit: false });
  await rm(temp.rigDir, { recursive: true, force: true });
  mkdirSync(temp.rigDir, { recursive: true });
  await temp.git("add", "-A");
  await temp.git("commit", "-q", "-m", "project");
  const created = await runJob(
    createOp,
    temp.rigDir,
    {
      // Ops never write hand-graded calibration files (FEAT-012 D9).
      writes: Object.fromEntries(
        Object.entries(fixtureFiles("swimming-mini")).filter(
          ([path]) => !path.startsWith("calibration/"),
        ),
      ),
    },
    {},
    testEnv(temp, dirs),
  );
  expect(created).toMatchObject({ exitCode: 0, commits: 1 });
  return created.jobId;
}

/** The job behind the last commit. */
const lastJob = async () =>
  (await temp.git("log", "-1", "--format=%(trailers:key=Rig-Job,valueonly)")).trim();

async function repoOf(): Promise<Repo> {
  const inspection = await inspectRepo(temp.rigDir, { env: temp.env });
  if (inspection.repo === undefined) {
    throw new Error("no repo");
  }
  return inspection.repo;
}

describe("rig revert", { timeout: 60_000 }, () => {
  it("is registered as a deterministic op that may undo a bad state", () => {
    expect(getOp("revert")).toBe(revertOp);
    expect(revertOp).toMatchObject({
      mode: "deterministic",
      requiresApproved: false,
      requiresValidHead: false,
      idStability: false,
      exactWrites: true,
    });
  });

  it("restores a two-task job in one commit, with the revert trailers", async () => {
    await setUp();
    const before = await head();
    const job = await touch({
      [EXHALE]: `${read(EXHALE)}# touched\n`,
      [SIDE]: `${read(SIDE)}# touched too\n`,
    });
    expect(await commitCount()).toBe(3);

    const result = await revert(job);
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect(await commitCount()).toBe(4);
    expect(await rigTree("HEAD")).toBe(await rigTree(before));

    const message = await temp.git("log", "-1", "--format=%B");
    expect(message).toContain(`rig revert: revert job ${job} (2 commits)`);
    expect(message).toContain(`Rig-Op: revert`);
    expect(message).toContain(`Rig-Reverts: ${job}`);
    expect(message).toContain(`Rig-Scope: job:${job}`);
    expect(message).toContain(`Rig-Job: ${result.jobId}`);
    expect(message).not.toContain("Rig-Agent");
  });

  it("refuses when a later commit changed one of the job's files, naming it (exit 3)", async () => {
    await setUp();
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    await userCommit(EXHALE, `${read(EXHALE)}# mine\n`, "my own edit");
    const later = (await temp.git("rev-parse", "--short=7", "HEAD")).trim();

    const error = await revertError(job);
    expect(error.exitCode).toBe(3);
    expect(error.message).toContain(later);
    expect(error.message).toContain("my own edit");
  });

  it("ignores later commits to unrelated files in a parent repository", async () => {
    await setUp("parent-repo");
    const before = await head();
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    writeFileSync(join(temp.repoRoot, "src", "app.txt"), "app v2\n");
    await temp.git("add", "-A");
    await temp.git("commit", "-q", "-m", "app work");

    expect(await revert(job)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(await rigTree("HEAD")).toBe(await rigTree(before));
    expect(readFileSync(join(temp.repoRoot, "src", "app.txt"), "utf8")).toBe("app v2\n");
  });

  it("undoes jobs on the same file one after another, newest first", async () => {
    await setUp();
    const original = read(EXHALE);
    const first = await touch({ [EXHALE]: `${original}# one\n` });
    const second = await touch({ [EXHALE]: `${original}# one\n# two\n` });
    expect((await revertError(first)).exitCode).toBe(3);

    const undone = (await revert(second)).jobId;
    expect(await planRevert(await repoOf(), first)).toMatchObject({ problems: [] });
    // Undoing the undo brings the second job's change back, so it is in the way again.
    await revert(undone);
    expect(read(EXHALE)).toContain("# two");
    expect((await revertError(first)).message).toContain("changed again by later commits");
    await revert(await lastJob());
    expect((await revert(first)).exitCode).toBe(0);
    expect(read(EXHALE)).toBe(original);
  });

  it("refuses to revert a job twice (exit 3)", async () => {
    await setUp();
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    const first = await revert(job);
    expect(first.exitCode).toBe(0);
    const error = await revertError(job);
    expect(error.exitCode).toBe(3);
    expect(error.message).toMatch(/already reverted/);
  });

  it("refuses a job with no commits on this branch (exit 2)", async () => {
    await setUp();
    const error = await revertError(UNKNOWN_JOB);
    expect(error.exitCode).toBe(2);
    expect(error.message).toMatch(/not found on this branch/);
  });

  it("refuses a job whose commits are on another branch (exit 2)", async () => {
    await setUp();
    await temp.git("checkout", "-q", "-b", "side");
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    await temp.git("checkout", "-q", "main");
    const error = await revertError(job);
    expect(error.exitCode).toBe(2);
    expect(error.message).toMatch(/not found on this branch/);
  });

  it("refuses an invalid job id (exit 2)", async () => {
    await setUp();
    const error = await revertError("not-a-ulid");
    expect(error.exitCode).toBe(2);
  });

  it("deletes a file the job added", async () => {
    await setUp();
    const before = await head();
    const added = "proposals/pool-diary.md";
    const job = await touch({
      [added]: read(PROPOSAL).replace("id: practice-log", "id: pool-diary"),
    });
    expect(read(added)).toContain("pool-diary");

    expect(await revert(job)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(() => read(added)).toThrow();
    expect(await rigTree("HEAD")).toBe(await rigTree(before));
  });

  it("restores a file the job deleted and removes items the job added (no id-stability gate)", async () => {
    await setUp();
    const before = await head();
    const job = await touch({
      [PROPOSAL]: null,
      [EXHALE]: `${read(EXHALE)}${followUp("q-new", "Is a steady exhale good?")}`,
    });
    expect(read(EXHALE)).toContain("q-new");

    expect(await revert(job)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(read(EXHALE)).not.toContain("q-new");
    expect(read(PROPOSAL)).toContain("practice-log");
    expect(await rigTree("HEAD")).toBe(await rigTree(before));
  });

  it("restores bytes exactly: a BOM and CRLF line endings come back", async () => {
    await setUp();
    const crlf = `﻿${read(PROPOSAL).replace(/\n/g, "\r\n")}`;
    await userCommit(PROPOSAL, crlf, "windows edit");
    const before = await head();
    const job = await touch({ [PROPOSAL]: `${read(PROPOSAL)}\nMore.\n` });
    expect(read(PROPOSAL)).not.toContain("\r\n");

    expect(await revert(job)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(read(PROPOSAL)).toBe(crlf);
    expect(await rigTree("HEAD")).toBe(await rigTree(before));
  });

  it("refuses to restore a file that was not UTF-8 text before the job (exit 3)", async () => {
    await setUp();
    const notes = "nodes/exhale-underwater/notes.txt";
    await userCommit(notes, new Uint8Array([0xff, 0xfe, 0x00, 0x41]), "binary notes");
    const job = await touch({ [notes]: "now text\n" });
    const error = await revertError(job);
    expect(error.exitCode).toBe(3);
    expect(error.message).toContain(`cannot restore ${notes}`);
  });

  it("undoes the job that created the rig: the rig folder is left empty in git", async () => {
    const created = await createRig();
    expect(await revert(created)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(await temp.git("ls-tree", "-r", "HEAD", "--", "rigs")).toBe("");
    expect(await temp.git("status", "--porcelain")).toBe("");
  });

  it("refuses to undo the job that made the course while other files would stay", async () => {
    const created = await createRig();
    const more = "proposals/second.md";
    const job = await touch({ [more]: read(PROPOSAL).replace("id: practice-log", "id: second") });
    await userCommit("nodes/side-breathing/mine.txt", "mine", "my own file");

    const both = await revertError(created);
    expect(both).toMatchObject({ exitCode: 3 });
    expect(both.message).toContain("2 other course files would stay behind");
    expect(both.message).toContain(`rig revert ${job}`);
    expect(both.message).toContain("my own file");
    expect((await revert(job)).exitCode).toBe(0);

    const one = await revertError(created);
    expect(one.message).toContain("1 other course file would stay behind");
    expect(one.message).not.toContain("rig revert");
    await temp.git("revert", "--no-edit", "HEAD~1");
    expect(await revert(created)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(await temp.git("ls-tree", "-r", "HEAD", "--", "rigs")).toBe("");
  });

  it("runs the gates on the result: a revert that would leave an invalid rig fails", async () => {
    await setUp();
    // A user commit breaks the rig; a job fixes it; reverting the job would break it again.
    await userCommit(EXHALE, "items: [\n", "broken by hand");
    const fixed = fixtureFiles("swimming-mini")[EXHALE] ?? "";
    const created = await runJob(
      createOp,
      temp.rigDir,
      { writes: { [EXHALE]: fixed } },
      {},
      testEnv(temp, dirs),
    );
    expect(created.exitCode).toBe(0);
    const before = await head();

    const result = await revert(created.jobId);
    expect(result).toMatchObject({ exitCode: 1, commits: 0 });
    expect(await head()).toBe(before);
    expect(read(EXHALE)).toBe(fixed);
  });

  it.each(LAYOUTS)("plan §9: a job is reverted in the %s layout", async (layout) => {
    await setUp(layout);
    const before = await head();
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    expect(await revert(job)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(await rigTree("HEAD")).toBe(await rigTree(before));
    expect((await temp.git("diff", before, "HEAD", "--", rigPath() || ".")).trim()).toBe("");
  });

  it("dry run lists the commits and paths, and changes nothing", async () => {
    await setUp();
    const job = await touch({
      [EXHALE]: `${read(EXHALE)}# touched\n`,
      "proposals/new.md": read(PROPOSAL).replace("id: practice-log", "id: new"),
    });
    const at = await head();
    const result = await dryRunJob(revertOp, temp.rigDir, { job }, {}, testEnv(temp, dirs));
    expect(result.exitCode).toBe(0);
    const notes = result.notes.join("\n");
    expect(notes).toContain(`would revert 2 commit(s) of job ${job}`);
    expect(notes).toContain(`would restore ${EXHALE}`);
    expect(notes).toContain("would delete proposals/new.md");
    expect(await head()).toBe(at);
  });

  it("dry run reports a refusal with its exit code", async () => {
    await setUp();
    const result = await dryRunJob(
      revertOp,
      temp.rigDir,
      { job: UNKNOWN_JOB },
      {},
      testEnv(temp, dirs),
    );
    expect(result.exitCode).toBe(2);
  });
});

describe("planRevert", { timeout: 60_000 }, () => {
  it("lists the job's commits oldest first, the touched paths and what to restore", async () => {
    await setUp();
    const base = await head();
    const job = await touch({
      [SIDE]: `${read(SIDE)}# b\n`,
      [EXHALE]: `${read(EXHALE)}# a\n`,
    });
    const { plan, problems } = await planRevert(await repoOf(), job);
    expect(problems).toEqual([]);
    expect(plan?.commits).toHaveLength(2);
    const order = (await temp.git("rev-list", "--reverse", `${base}..HEAD`)).trim().split("\n");
    expect(plan?.commits).toEqual(order);
    expect(plan?.base).toBe(base);
    expect(plan?.paths).toEqual([EXHALE, SIDE].sort());
    expect(plan?.restore[EXHALE]).toBe(fixtureFiles("swimming-mini")[EXHALE]);
  });
});

describe("locateRevertRig", { timeout: 60_000 }, () => {
  it("uses the rig the job log names when it still holds the same rig", async () => {
    await setUp();
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    expect(await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: job })).toBe(temp.rigDir);
    expect(
      await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: job, rigDir: "/somewhere/else" }),
    ).toBe(temp.rigDir);
  });

  it("falls back to the rig flag when there is no job log, and refuses without it", async () => {
    await setUp();
    expect(
      await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: UNKNOWN_JOB, rigDir: temp.rigDir }),
    ).toBe(temp.rigDir);
    const error = await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: UNKNOWN_JOB }).catch(
      (cause: unknown) => cause,
    );
    expect(error).toMatchObject({ exitCode: 2 });
    expect((error as Error).message).toMatch(/no job log/);
  });

  it("works with a missing job log and the rig flag, end to end", async () => {
    await setUp();
    const before = await head();
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    await rm(join(dirs.jobsDir, `${job}.jsonl`));
    const rigDir = await locateRevertRig({
      jobsDir: dirs.jobsDir,
      jobId: job,
      rigDir: temp.rigDir,
    });
    expect(await revert(job, { rig: rigDir })).toMatchObject({ exitCode: 0 });
    expect(await rigTree("HEAD")).toBe(await rigTree(before));
  });

  it("asks for the rig flag when the logged folder moved, and checks its uuid", async () => {
    await setUp();
    const job = await touch({ [EXHALE]: `${read(EXHALE)}# touched\n` });
    const log = join(dirs.jobsDir, `${job}.jsonl`);
    writeFileSync(
      log,
      readFileSync(log, "utf8").replaceAll(JSON.stringify(temp.rigDir).slice(1, -1), "/gone/rig"),
    );
    const moved = await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: job }).catch(
      (cause: unknown) => cause,
    );
    expect(moved).toMatchObject({ exitCode: 2 });
    expect((moved as Error).message).toContain("/gone/rig");
    expect(await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: job, rigDir: temp.rigDir })).toBe(
      temp.rigDir,
    );

    const other = await makeTempRig("aws-mini");
    try {
      const wrong = await locateRevertRig({
        jobsDir: dirs.jobsDir,
        jobId: job,
        rigDir: other.rigDir,
      }).catch((cause: unknown) => cause);
      expect(wrong).toMatchObject({ exitCode: 2 });
      expect((wrong as Error).message).toMatch(/not the rig/);
    } finally {
      await other.cleanup();
    }
  });

  it("refuses an invalid job id (exit 2)", async () => {
    await expect(locateRevertRig({ jobsDir: dirs.jobsDir, jobId: "nope" })).rejects.toMatchObject({
      exitCode: 2,
    });
  });
});
