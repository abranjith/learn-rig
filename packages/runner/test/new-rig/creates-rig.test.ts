// @module-tag git
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { jobLogPath } from "../../src/job/log.js";
import { acquireRigLock, rigLockKey } from "../../src/locks/rig-lock.js";
import { planRigFolder, prepareRigFolder } from "../../src/new-rig/prepare.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  createAgent,
  type JobDirs,
  makeJobDirs,
  stagingLeft,
  testCreateOp,
  testEnv,
} from "../helpers/test-ops.js";

const UUID = "0b3f8e4c-5d6a-4b7c-8d9e-0f1a2b3c4d5e";
const ARGS = { id: "demo-rig", uuid: UUID };

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const logOf = (jobId: string) =>
  parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, jobId), "utf8")).events;

/** A fresh rig folder of its own: created and `git init`ed, nothing committed. */
async function freshFolder(): Promise<string> {
  temp = await makeTempRig("swimming-mini", { repo: false });
  const dir = join(temp.root, "library", "demo-rig");
  await prepareRigFolder(await planRigFolder(dir, { gitInit: "yes", env: temp.env }), {
    env: temp.env,
  });
  return dir;
}

describe("an op that creates a rig", { timeout: 60_000 }, () => {
  it("commits the first commit on the unborn branch, with trailers, and reports the uuid", async () => {
    const dir = await freshFolder();
    const adapter = createAgent("demo-rig", UUID, { notes: ["pick a mentor name you like"] });
    const result = await runJob(testCreateOp, dir, ARGS, {}, testEnv(temp, dirs, { adapter }));

    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect(result.rig).toMatchObject({ uuid: UUID, id: "demo-rig", path: dir });
    expect(result.tasks[0]?.notes).toEqual(["pick a mentor name you like"]);
    const git = (...args: string[]) => temp.git("-C", dir, ...args);
    expect((await git("rev-list", "--count", "HEAD")).trim()).toBe("1");
    const message = await git("log", "-1", "--format=%B");
    expect(message).toContain("rig test-create: create the rig");
    expect(message).toContain("Rig-Op: test-create");
    expect(message).toContain(`Rig-Job: ${result.jobId}`);
    expect((await git("ls-files")).split("\n").sort()).toEqual(["curriculum.yaml", "rig.yaml"]);
    expect(await stagingLeft(dirs)).toEqual([]);

    const end = logOf(result.jobId).find((event) => event.type === "job_end");
    expect(end).toMatchObject({ status: "succeeded", rigUuid: UUID, commits: 1 });
  });

  it("takes the lock by path (there is no uuid yet)", async () => {
    const dir = await freshFolder();
    const held = await acquireRigLock(dirs.locksDir, await rigLockKey({ dir }), {
      jobId: "01JF0000000000000000000000",
      op: "other",
      startedAt: new Date().toISOString(),
    });
    try {
      await expect(
        runJob(
          testCreateOp,
          dir,
          ARGS,
          {},
          testEnv(temp, dirs, { adapter: createAgent("demo-rig", UUID) }),
        ),
      ).rejects.toMatchObject({ exitCode: 3 });
      expect(existsSync(join(dir, "rig.yaml"))).toBe(false);
    } finally {
      await held.release();
    }
  });

  it("inside a parent repository commits only the rig's files and leaves others staged", async () => {
    temp = await makeTempRig("swimming-mini", { layout: "parent-repo" });
    const dir = join(temp.repoRoot, "rigs", "demo-rig");
    mkdirSync(dir);
    writeFileSync(join(temp.repoRoot, "src", "staged.txt"), "mine\n");
    await temp.git("add", "src/staged.txt");
    // A staged file blocks a job only when it is inside the rig folder.
    const result = await runJob(
      testCreateOp,
      dir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter: createAgent("demo-rig", UUID) }),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    const files = (await temp.git("show", "--name-only", "--format=", "HEAD")).trim().split("\n");
    expect(files.sort()).toEqual(["rigs/demo-rig/curriculum.yaml", "rigs/demo-rig/rig.yaml"]);
    expect(await temp.git("diff", "--cached", "--name-only")).toBe("src/staged.txt");
  });

  it("a gate failure commits nothing and leaves the folder empty", async () => {
    const dir = await freshFolder();
    const adapter = createAgent("demo-rig", UUID, { bad: true });
    const result = await runJob(testCreateOp, dir, ARGS, {}, testEnv(temp, dirs, { adapter }));
    expect(result).toMatchObject({ status: "failed", commits: 0 });
    expect(result.rig.uuid).toBeUndefined();
    expect(existsSync(join(dir, "rig.yaml"))).toBe(false);
    expect(await stagingLeft(dirs)).toEqual([]);
  });

  it("uses the op's default budget, and the flag wins over it", async () => {
    const dir = await freshFolder();
    const adapter = createAgent("demo-rig", UUID);
    const dry = await dryRunJob(testCreateOp, dir, ARGS, {}, testEnv(temp, dirs, { adapter }));
    expect(dry.settings?.budgetUsd).toBe(3);
    const flagged = await dryRunJob(
      testCreateOp,
      dir,
      ARGS,
      { maxBudgetUsd: 0.5 },
      testEnv(temp, dirs, { adapter }),
    );
    expect(flagged.settings?.budgetUsd).toBe(0.5);
  });

  it("stages with the policy from the op's args when there is no rig", async () => {
    const dir = await freshFolder();
    const adapter = createAgent("demo-rig", UUID);
    const result = await runJob(
      testCreateOp,
      dir,
      { ...ARGS, sources: { local: ["coaching-notes"] } },
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result.status).toBe("succeeded");
    expect(adapter.calls[0]?.profile.localSources).toEqual([
      { id: "coaching-notes", root: dirs.notesDir },
    ]);
  });
});

describe("the dry run of an op that creates a rig", { timeout: 60_000 }, () => {
  it("outside any repository describes the folder plan and creates nothing", async () => {
    temp = await makeTempRig("swimming-mini", { repo: false });
    const dir = join(temp.root, "library", "demo-rig");
    const result = await dryRunJob(
      testCreateOp,
      dir,
      ARGS,
      { gitConsent: "yes" },
      testEnv(temp, dirs, { adapter: createAgent("demo-rig", UUID) }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.notes).toEqual(
      expect.arrayContaining([`would create ${dir}`, `would run git init in ${dir}`]),
    );
    expect(result.tasks.map((task) => task.id)).toEqual(["create"]);
    expect(existsSync(join(temp.root, "library"))).toBe(false);
    expect(await stagingLeft(dirs)).toEqual([]);
    expect(readdirSync(dirs.jobsDir)).toEqual([]);
    expect(readdirSync(dirs.locksDir)).toEqual([]);
  });

  it("without consent reports exit 3 naming the flag", async () => {
    temp = await makeTempRig("swimming-mini", { repo: false });
    const dir = join(temp.root, "demo-rig");
    const result = await dryRunJob(
      testCreateOp,
      dir,
      ARGS,
      { gitConsent: "no" },
      testEnv(temp, dirs, { adapter: createAgent("demo-rig", UUID) }),
    );
    expect(result.exitCode).toBe(3);
    expect(result.problems.join("\n")).toContain("--git-init");
    expect(existsSync(dir)).toBe(false);
  });
});
