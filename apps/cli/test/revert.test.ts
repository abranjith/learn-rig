// @module-tag git
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

const LAYER = "nodes/vpc-basics/L0.md";
const UNKNOWN_JOB = "01JFABCDEFGHJKMNPQRSTVWXYZ";

/** A rig with one review job committed, sharing one home with later commands. */
async function reviewed() {
  const repo = await gitRig("aws-mini");
  const homedir = tempDir("learn-rig-home-");
  const before = readFileSync(join(repo.rigDir, LAYER), "utf8");
  const head = await repo.git("rev-parse", "HEAD");
  const review = await rig(["review", repo.rigDir, "--node", "vpc-basics", "--json"], {
    env: repo.env,
    homedir,
  });
  expect(review.code).toBe(0);
  const jobId = (JSON.parse(review.out) as { jobId: string }).jobId;
  const run = (args: readonly string[]) => rig(args, { env: repo.env, homedir });
  return { repo, homedir, before, head, jobId, run };
}

// Each case commits a review before reverting it. Git is slower under parallel Windows CI load.
describe("rig revert", { timeout: 90_000 }, () => {
  it("undoes a job by id alone, in one commit, and prints the summary", async () => {
    const { repo, before, head, jobId, run } = await reviewed();
    const result = await run(["revert", jobId]);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/revert: committed [0-9a-f]{7}/);
    expect(readFileSync(join(repo.rigDir, LAYER), "utf8")).toBe(before);
    expect(await repo.git("diff", head, "HEAD")).toBe("");
    const message = await repo.git("log", "-1", "--format=%B");
    expect(message).toContain(`Rig-Reverts: ${jobId}`);
    expect(message).toContain("Rig-Op: revert");
  });

  it("refuses a second revert of the same job (exit 3)", async () => {
    const { jobId, run } = await reviewed();
    expect((await run(["revert", jobId])).code).toBe(0);
    const again = await run(["revert", jobId]);
    expect(again.code).toBe(3);
    expect(again.err).toContain("already reverted");
  });

  it("refuses when later commits changed the job's files (exit 3)", async () => {
    const { repo, jobId, run } = await reviewed();
    const path = join(repo.rigDir, LAYER);
    writeFileSync(path, `${readFileSync(path, "utf8")}\nOne more line.\n`);
    await repo.git("commit", "-qam", "my edit");
    const result = await run(["revert", jobId]);
    expect(result.code).toBe(3);
    expect(result.err).toContain("my edit");
  });

  it("needs --rig when there is no job log (exit 2), and works with it", async () => {
    const { repo, homedir, head, jobId, run } = await reviewed();
    rmSync(join(homedir, "learn-rig", "jobs", `${jobId}.jsonl`), { force: true });
    const unknown = await rig(["revert", UNKNOWN_JOB], { env: repo.env, homedir });
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("no job log");

    const result = await run(["revert", jobId, "--rig", repo.rigDir]);
    expect(result.code).toBe(0);
    expect(await repo.git("diff", head, "HEAD")).toBe("");
  });

  it("an unknown job with --rig exits 2; a bad job id exits 2", async () => {
    const { repo, run } = await reviewed();
    const unknown = await run(["revert", UNKNOWN_JOB, "--rig", repo.rigDir]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("not found on this branch");
    const bad = await run(["revert", "nope"]);
    expect(bad.code).toBe(2);
  });

  it("--dry-run lists the commits and paths and changes nothing", async () => {
    const { repo, jobId, run } = await reviewed();
    const at = await repo.git("rev-parse", "HEAD");
    const result = await run(["revert", jobId, "--dry-run"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain(`would revert 1 commit(s) of job ${jobId}`);
    expect(result.out).toContain(`would restore ${LAYER}`);
    expect(await repo.git("rev-parse", "HEAD")).toBe(at);
  });

  it("--json prints the job result", async () => {
    const { jobId, run } = await reviewed();
    const result = await run(["revert", jobId, "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ op: "revert", status: "succeeded", commits: 1 });
  });
});

it("refuses to undo a build that is still running (exit 3)", async () => {
  const repo = await gitRig("aws-mini");
  const homedir = tempDir("learn-rig-home-");
  const uuid = "72b1b4b8-a232-4270-87ad-a64eb202e625";
  const at = "2026-12-24T00:00:00.000Z";
  const home = join(homedir, "learn-rig");
  for (const name of ["jobs", "locks"]) mkdirSync(join(home, name), { recursive: true });
  writeFileSync(
    join(home, "jobs", `${UNKNOWN_JOB}.jsonl`),
    `${JSON.stringify({
      v: 1,
      jobId: UNKNOWN_JOB,
      seq: 0,
      at,
      type: "job_start",
      op: "build",
      opVersion: "1.0.0",
      origin: "cli",
      rig: { uuid, id: "aws-mini", path: repo.rigDir },
      args: {},
      concurrency: 1,
    })}\n`,
  );
  writeFileSync(
    join(home, "locks", `build-${uuid}.lock`),
    JSON.stringify({
      jobId: UNKNOWN_JOB,
      op: "build",
      pid: process.pid,
      hostname: hostname(),
      startedAt: at,
    }),
  );
  const result = await rig(["revert", UNKNOWN_JOB], { env: repo.env, homedir });
  expect(result.code).toBe(3);
  expect(result.err).toContain("still running");
}, 60_000);
