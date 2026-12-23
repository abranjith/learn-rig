import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createBuildRepository,
  createJobRepository,
  importJobLogs,
  latestBuild,
  openDatabase,
} from "../../src/index.js";

const uuid = "6a1c5601-2a1d-4ae8-b461-18b502ac55e0";
const other = "72b1b4b8-a232-4270-87ad-a64eb202e625";
const at = "2026-12-24T00:00:00.000Z";
const later = "2026-12-24T03:00:00.000Z";
const clock = () => Date.parse(at);
/** ULIDs that sort by number. */
const id = (n: number) => `01J${String(n).padStart(23, "0")}`;

let folder: string;
let db: ReturnType<typeof openDatabase>;
let builds: ReturnType<typeof createBuildRepository>;
let jobs: ReturnType<typeof createJobRepository>;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "learn-rig-builds-"));
  db = openDatabase(folder);
  const insert = db.sqlite.prepare(
    "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, ?, 'Paper', '/paper', 'available', 0, 0)",
  );
  insert.run(uuid, "paper");
  insert.run(other, "other");
  builds = createBuildRepository(db, clock);
  jobs = createJobRepository(db, clock);
});
afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

const log = (jobId: string, ...events: object[]) =>
  writeFile(
    join(folder, `${jobId}.jsonl`),
    events.map((data, seq) => `${JSON.stringify({ v: 1, jobId, seq, at, ...data })}\n`).join(""),
  );
const start = (op: string, extra: object = {}, rigUuid = uuid) => ({
  type: "job_start",
  op,
  opVersion: "1.0.0",
  origin: "cli",
  rig: { path: "paper", uuid: rigUuid },
  args: {},
  concurrency: 1,
  ...extra,
});
const state = (name: string, reason?: string, continuesAt?: string) => ({
  type: "build_state",
  state: name,
  reason,
  message: "…",
  continuesAt,
});
const end = (status = "succeeded") => ({
  type: "job_end",
  status,
  exitCode: status === "succeeded" ? 0 : 1,
  commits: 0,
  costUsd: 0,
});
const commit = {
  type: "commit",
  sha: "a".repeat(40),
  scope: "node",
  taskId: "node",
  committedAt: at,
  paths: ["node.md"],
};
const sync = async (live: string[] = []) =>
  (await importJobLogs(db, { jobsDir: folder, clock, live: new Set(live) })).imported;

describe("importing builds", () => {
  it.each([
    ["finished", "complete", "succeeded"],
    ["finished", "incomplete", "failed"],
    ["paused", "review", "succeeded"],
    ["stopped", "cancelled", "cancelled"],
  ])("saves %s (%s) once", async (name, reason, status) => {
    await log(id(1), start("build"), state("running"), state(name, reason), end(status));
    expect(await sync()).toBe(1);
    expect(builds.getBuild(id(1))).toMatchObject({
      rigId: "paper",
      jobStatus: status,
      state: name,
      reason,
      continuesAt: null,
    });
    expect(await sync()).toBe(0);
  });

  it("follows a live build when only its state changed, and marks a crash", async () => {
    await log(id(1), start("build"), state("running"));
    expect(await sync([id(1)])).toBe(1);
    await log(id(1), start("build"), state("running"), state("waiting", "usage_limit", later));
    expect(await sync([id(1)])).toBe(1);
    expect(builds.getBuild(id(1))).toMatchObject({
      state: "waiting",
      continuesAt: new Date(later),
      jobStatus: "running",
    });
    expect(await sync([id(1)])).toBe(0);
    expect(await sync()).toBe(1);
    expect(builds.getBuild(id(1))).toMatchObject({
      state: "stopped",
      reason: "interrupted",
      continuesAt: null,
      jobStatus: "interrupted",
    });
  });

  it("marks a build without a log as interrupted", async () => {
    jobs.insertShellJob({ id: id(1), op: "build", rigUuid: uuid, args: {} });
    jobs.markRunning(id(1));
    expect(builds.setBuildState(id(1), { state: "running", reason: null, continuesAt: null })).toBe(
      true,
    );
    await sync();
    expect(builds.getBuild(id(1))).toMatchObject({ state: "stopped", reason: "interrupted" });
  });

  it("saves the state of a finished build that has none yet", async () => {
    jobs.insertShellJob({ id: id(1), op: "build", rigUuid: uuid, args: {} });
    jobs.finishJob(id(1), { status: "succeeded", exitCode: 0, endedAt: new Date(at) });
    await log(id(1), start("build"), state("paused", "review"), end());
    await sync();
    expect(builds.getBuild(id(1))).toMatchObject({ state: "paused", jobStatus: "succeeded" });
  });

  it("lists the jobs of a build, also when their logs came first", async () => {
    await log(id(3), start("assess", { parent: id(1) }), end());
    await log(id(2), start("author", { parent: id(1) }), commit, end());
    await sync();
    await log(id(1), start("build"), state("finished", "complete"), end());
    await sync();
    expect(builds.listBuildChildren(id(1)).map((job) => job.id)).toEqual([id(2), id(3)]);
    expect(builds.listBuildChildren(id(1))[0]?.commits).toHaveLength(1);
  });

  it("marks an undone build and its parts, but not its approval or earlier undos", async () => {
    await log(id(1), start("build"), state("finished", "complete"), end());
    await log(id(2), start("approve", { parent: id(1) }), commit, end());
    await log(id(3), start("author", { parent: id(1) }), commit, end());
    await log(id(4), start("author", { parent: id(1) }), commit, end());
    await log(id(5), start("revert", { args: { job: id(4) } }), commit, end());
    await log(id(6), start("revert", { args: { job: id(1) } }), commit, end());
    await sync();
    const decided = (n: number) => {
      const row = jobs.getJob(id(n));
      return [row?.decision, row?.revertJobId];
    };
    expect(decided(1)).toEqual(["reverted", id(6)]);
    expect(decided(2)).toEqual(["pending", null]);
    expect(decided(3)).toEqual(["reverted", id(6)]);
    expect(decided(4)).toEqual(["reverted", id(5)]);
    expect(await sync()).toBe(0);
  });

  it("doesn't mark a job without commits that isn't a build or revision", async () => {
    await log(id(1), start("author"), end());
    await log(id(2), start("revert", { args: { job: id(1) } }), end());
    await sync();
    expect(jobs.getJob(id(1))?.decision).toBeNull();
  });
});

describe("the active builds", () => {
  const build = (
    n: number,
    name: "running" | "waiting" | "paused" | "finished",
    rigUuid = uuid,
  ) => {
    jobs.insertShellJob({ id: id(n), op: "build", rigUuid, args: {} });
    builds.setBuildState(id(n), {
      state: name,
      reason: null,
      continuesAt: name === "waiting" ? new Date(later) : null,
    });
  };
  const active = () => builds.listActiveBuilds().map((b) => b.id);

  it("holds only the newest build of each course", () => {
    build(1, "paused");
    build(2, "waiting", other);
    expect(active()).toEqual([id(2), id(1)]);
    build(3, "finished");
    expect(active()).toEqual([id(2)]);
    build(4, "running");
    expect(active()).toEqual([id(4), id(2)]);
  });

  it("hides a dismissed build, which only a paused one can be", () => {
    build(1, "running");
    expect(builds.dismissBuild(id(1))).toBe(false);
    builds.setBuildState(id(1), { state: "paused", reason: "review", continuesAt: null });
    expect(builds.dismissBuild(id(1))).toBe(true);
    expect(builds.dismissBuild(id(1))).toBe(false);
    expect(active()).toEqual([]);
    expect(builds.getBuild(id(1))?.dismissedAt).toEqual(new Date(at));
    builds.setBuildState(id(1), { state: "running", reason: null, continuesAt: null });
    expect(active()).toEqual([id(1)]);
  });

  it("saves a state for builds only, and only when it changed", () => {
    build(1, "running");
    const running = { state: "running", reason: null, continuesAt: null } as const;
    expect(builds.setBuildState(id(1), running)).toBe(false);
    expect(builds.setBuildState(id(9), running)).toBe(false);
    jobs.insertShellJob({ id: id(2), op: "author", rigUuid: uuid, args: {} });
    expect(builds.setBuildState(id(2), running)).toBe(false);
  });
});

describe("latestBuild", () => {
  const problem = (node: string) => ({ scope: node, node, code: "failed", message: "It failed." });
  const partEnd = (part: string, failed: object[], skipped: object[] = []) => ({
    type: "part_end",
    part,
    index: 1,
    of: 2,
    status: "incomplete",
    jobs: [],
    done: 0,
    total: 2,
    costUsd: 0,
    failed,
    skipped,
  });

  it("finds the newest build of the course and the last end of each part", async () => {
    await log(id(1), start("build"), state("finished", "complete"), end());
    await log(
      id(2),
      start("build"),
      partEnd("one", [problem("a")]),
      partEnd("one", [problem("a"), problem("b")]),
      partEnd("two", [], [problem("c")]),
      state("finished", "incomplete"),
      end("failed"),
    );
    await log(id(3), start("build", {}, other), state("running"));
    // Other logs are only looked at by their first line: the rest of these can't be read.
    await Promise.all(
      Array.from({ length: 297 }, (_, n) =>
        writeFile(
          join(folder, `${id(n + 4)}.jsonl`),
          `${JSON.stringify({ v: 1, jobId: id(n + 4), seq: 0, at, ...start("author") })}\n{broken\n`,
        ),
      ),
    );
    const found = await latestBuild(folder, uuid);
    expect(found).toMatchObject({ id: id(2), state: "finished", reason: "incomplete" });
    expect(found?.failed.map((p) => p.node)).toEqual(["a", "b"]);
    expect(found?.skipped.map((p) => p.node)).toEqual(["c"]);
  });

  it("is undefined without a build or a folder", async () => {
    await log(id(1), start("author"), end());
    expect(await latestBuild(folder, uuid)).toBeUndefined();
    expect(await latestBuild(join(folder, "missing"), uuid)).toBeUndefined();
  });
});
