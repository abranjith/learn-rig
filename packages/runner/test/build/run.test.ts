// @module-tag git
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parse } from "yaml";
import { lockBuild } from "../../src/build/lock.js";
import { runBuild } from "../../src/build/run.js";
import { AUTHOR_SKILLS } from "../helpers/author.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, testEnv, workspaceAgent } from "../helpers/test-ops.js";

let temp: TempRig, dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});
function setup() {
  const input = {
    rigDir: temp.rigDir,
    args: { approve: false, pauseAfterPart: false },
    options: {},
  };
  const env = testEnv(temp, dirs, {
    adapter: workspaceAgent(() => [
      { type: "error", code: "max_turns", message: "failed lesson", retryable: false },
    ]),
    clock: () => new Date("2026-12-24T00:00:00Z"),
    skillsDir: AUTHOR_SKILLS,
    registry: {
      "aws-docs": {
        type: "mcp",
        readTools: [],
        addedAt: "2026-12-14T00:00:00Z",
        server: { id: "aws-docs", transport: "stdio", command: "unused", args: [], env: {} },
      },
    },
  });
  return { input, env };
}
it("refuses an overlapping build before writing logs", async () => {
  const { input, env } = setup();
  const uuid = parse(readFileSync(join(temp.rigDir, "rig.yaml"), "utf8")).uuid;
  const lock = await lockBuild(env, uuid, env.newJobId());
  try {
    await expect(runBuild(input, env)).rejects.toMatchObject({
      exitCode: 3,
      message: expect.stringContaining(lock.info.jobId),
    });
    expect(readdirSync(dirs.jobsDir)).toEqual([]);
  } finally {
    await lock.release();
  }
}, 60000);
it("lists failed lessons and releases its lock", async () => {
  const { input, env } = setup();
  const result = await runBuild(input, env);
  expect(result).toMatchObject({ reason: "incomplete", exitCode: 1, commits: 0 });
  expect(result.failed[0]?.node).toBe("subnets-and-routing");
  expect(readdirSync(dirs.locksDir)).toEqual([]);
}, 90000);
it("requires approval before writing logs", async () => {
  const { input, env } = setup();
  const file = join(temp.rigDir, "curriculum.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace("approved", "proposed"));
  await temp.git("commit", "-qam", "propose");
  await expect(runBuild(input, env)).rejects.toMatchObject({
    exitCode: 3,
    message: expect.stringContaining("--approve"),
  });
  expect(readdirSync(dirs.jobsDir)).toEqual([]);
}, 60000);

it("rechecks old pages of unfinished topics only and continues on refusal", async () => {
  const { input, env } = setup();
  const urls: string[] = [];
  const result = await runBuild(input, {
    ...env,
    clock: () => new Date("2027-01-01T00:00:00Z"),
    openPage: async (url) => {
      urls.push(url);
      return { hops: [], problem: { code: "not_allowed", message: "refused" } };
    },
  });
  expect(urls).toHaveLength(2);
  expect(result.warnings).toHaveLength(2);
  expect(result.reason).toBe("incomplete");
}, 90000);
it("raises an old range once and keeps setup outside the undo group", async () => {
  const { input, env } = setup();
  const manifest = join(temp.rigDir, "rig.yaml");
  writeFileSync(manifest, readFileSync(manifest, "utf8").replace("^1.3.0", "^1.2.0"));
  for (const topic of ["vpc-basics", "subnets-and-routing"]) {
    const file = join(temp.rigDir, "nodes", topic, "sources.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^planned:.*/ms, ""));
  }
  await temp.git("rm", "research.yaml");
  await temp.git("commit", "-qam", "old range");
  expect((await runBuild(input, env)).commits).toBe(1);
  expect(await temp.git("log", "-1", "--format=%B")).not.toContain("Rig-Parent:");
  expect((await runBuild(input, env)).commits).toBe(0);
}, 120000);

it("reports refusal when a proposed plan still needs sources", async () => {
  const { input, env } = setup();
  const file = join(temp.rigDir, "curriculum.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace("approved", "proposed"));
  await temp.git("commit", "-qam", "propose");
  input.args.approve = true;
  const result = await runBuild(input, env);
  expect(result).toMatchObject({ reason: "approval_failed", commits: 0 });
}, 60000);
