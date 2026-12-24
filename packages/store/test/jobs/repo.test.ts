import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createBuildRepository,
  createJobRepository,
  openDatabase,
  rigLockHeld,
  saveJobLog,
} from "../../src/index.js";

const uuid = "6a1c5601-2a1d-4ae8-b461-18b502ac55e0";
const other = "72b1b4b8-a232-4270-87ad-a64eb202e625";
const at = "2026-12-24T00:00:00.000Z";
const clock = () => Date.parse(at);
const id = (n: number) => `01J${String(n).padStart(23, "0")}`;

let folder: string;
let db: ReturnType<typeof openDatabase>;
let jobs: ReturnType<typeof createJobRepository>;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "learn-rig-jobs-"));
  db = openDatabase(folder);
  const insert = db.sqlite.prepare(
    "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, ?, 'Paper', '/paper', 'available', 0, 0)",
  );
  insert.run(uuid, "paper");
  insert.run(other, "other");
  jobs = createJobRepository(db, clock);
});
afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

function add(
  n: number,
  op: string,
  { parent, rig = uuid }: { parent?: number; rig?: string } = {},
) {
  jobs.insertShellJob({ id: id(n), op, rigUuid: rig, args: {} });
  jobs.markRunning(id(n));
  if (parent !== undefined) expect(jobs.linkParent(id(n), id(parent))).toBe(true);
}
const finish = (n: number, commits = 1) =>
  jobs.finishJob(id(n), {
    status: "succeeded",
    exitCode: 0,
    endedAt: new Date(clock()),
    summary: {
      opVersion: "1",
      commits: commits ? [{ sha: String(n).repeat(40), scope: "x", committedAt: new Date(0) }] : [],
    },
  });
const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

describe("lists", () => {
  beforeEach(() => {
    add(1, "build");
    add(2, "author", { parent: 1 });
    add(3, "assess", { parent: 1 });
    add(4, "review");
    add(5, "build", { rig: other });
  });

  it("leave out jobs that belong to another, unless asked for them", () => {
    expect(ids(jobs.listJobs({ limit: 10 }))).toEqual([id(5), id(4), id(1)]);
    expect(ids(jobs.listJobs({ limit: 10, parent: id(1) }))).toEqual([id(3), id(2)]);
    expect(jobs.listJobs({ limit: 10, parent: id(4) })).toEqual([]);
  });

  it("filter by course and operation, in pages", () => {
    expect(ids(jobs.listJobs({ limit: 10, op: "build" }))).toEqual([id(5), id(1)]);
    expect(ids(jobs.listJobs({ limit: 1, op: "build", rigUuid: uuid }))).toEqual([id(1)]);
    expect(ids(jobs.listJobs({ limit: 10, op: "author" }))).toEqual([]);
    expect(ids(jobs.listJobs({ limit: 10, before: id(4) }))).toEqual([id(1)]);
    expect(ids(jobs.listJobs({ limit: 10, parent: id(1), before: id(3) }))).toEqual([id(2)]);
  });

  it("give children oldest first, and running jobs that have no parent", () => {
    expect(ids(jobs.childJobs(id(1)))).toEqual([id(2), id(3)]);
    expect(ids(jobs.runningJobs(["build", "author"])).sort()).toEqual([id(1), id(5)]);
    finish(5);
    expect(ids(jobs.runningJobs(["build"]))).toEqual([id(1)]);
  });

  it("know the newest build of each course", () => {
    const builds = createBuildRepository(db, clock);
    add(6, "build");
    expect(builds.newestBuild(uuid)).toBe(id(6));
    expect(builds.newestBuild("f0000000-0000-4000-8000-000000000000")).toBeUndefined();
    expect(ids(builds.newestBuilds()).sort()).toEqual([id(5), id(6)]);
    expect(ids(builds.listBuildChildren(id(1)))).toEqual([id(2), id(3)]);
  });
});

it("keeps several jobs at once, and only those with changes that wait", () => {
  for (const n of [1, 2, 3, 4]) add(n, "author");
  finish(1);
  finish(2);
  finish(3, 0);
  expect(jobs.acknowledge(id(1), id(3), id(4))).toBe(true);
  expect([1, 2, 3, 4].map((n) => jobs.getJob(id(n))?.decision)).toEqual([
    "kept",
    "pending",
    null,
    null,
  ]);
  expect(jobs.acknowledge(id(1), id(3))).toBe(false);
  expect(jobs.acknowledge()).toBe(false);
});

describe("saveJobLog", () => {
  const event = (seq: number, data: object): JobLogEvent =>
    jobLogEventSchema.parse({ v: 1, jobId: id(2), seq, at, ...data });
  const start = event(0, {
    type: "job_start",
    op: "author",
    opVersion: "2",
    origin: "cli",
    rig: { path: "paper", uuid },
    args: {},
    concurrency: 1,
  });
  const commit = event(1, {
    type: "commit",
    sha: "a".repeat(40),
    scope: "node:a/L0",
    taskId: "a",
    committedAt: at,
    paths: ["a.md"],
  });
  const end = event(2, { type: "job_end", status: "failed", exitCode: 1, commits: 1, costUsd: 0 });

  it("updates a known job and leaves its parent alone", () => {
    add(1, "build");
    add(2, "author", { parent: 1 });
    expect(saveJobLog(db, id(2), [start, commit], clock)).toBe(true);
    expect(jobs.getJob(id(2))).toMatchObject({
      status: "running",
      parentJobId: id(1),
      endedAt: null,
      decision: null,
      commits: [{ scope: "node:a/L0" }],
    });
    expect(saveJobLog(db, id(2), [start, commit, end], clock)).toBe(true);
    expect(jobs.getJob(id(2))).toMatchObject({
      status: "failed",
      exitCode: 1,
      decision: "pending",
      endedAt: new Date(at),
    });
    // An ended job never changes again.
    expect(saveJobLog(db, id(2), [start], clock)).toBe(false);
  });

  it("ignores unknown jobs and the events of another one", () => {
    expect(saveJobLog(db, id(2), [start], clock)).toBe(false);
    add(3, "author");
    expect(saveJobLog(db, id(3), [start], clock)).toBe(false);
    expect(saveJobLog(db, id(3), [], clock)).toBe(false);
  });
});

it("reads the lock of a course and the one of its build separately", async () => {
  const locksDir = join(folder, "locks");
  await mkdir(locksDir);
  const check = { hostname: "local", isAlive: (pid: number) => pid === 2 };
  const lock = (name: string, pid: number, hostname = "local") =>
    writeFile(
      join(locksDir, `${name}.lock`),
      JSON.stringify({ jobId: id(1), hostname, pid, op: "author", startedAt: at }),
    );
  const held = (build = false) => rigLockHeld(locksDir, uuid, { ...check, build });
  expect(held()).toBe(false);
  await lock(`build-${uuid}`, 2);
  expect([held(), held(true)]).toEqual([false, true]);
  await lock(uuid, 1);
  expect(held()).toBe(false);
  await lock(uuid, 1, "foreign");
  expect(held()).toBe(true);
  await writeFile(join(locksDir, `${uuid}.lock`), "{");
  expect(held()).toBe(false);
});

it("names the course of a job once, and only when it had none", () => {
  jobs.insertShellJob({ id: id(1), op: "new", rigUuid: null, args: {} });
  expect(jobs.linkRig(id(1), uuid)).toBe(true);
  expect(jobs.getJob(id(1))).toMatchObject({ rigUuid: uuid, rigId: "paper" });
  expect(jobs.linkRig(id(1), other)).toBe(false);
  expect(jobs.getJob(id(1))?.rigUuid).toBe(uuid);
  expect(jobs.linkRig(id(2), uuid)).toBe(false);
});

it("gives a creation that was cut short the course its own jobs name", () => {
  const start = (n: number, op: string) =>
    jobs.insertShellJob({ id: id(n), op, rigUuid: null, args: {} });
  start(1, "new");
  add(2, "author", { parent: 1 });
  // No course was saved, another op, and a course that is known already.
  start(3, "new");
  start(4, "research");
  add(5, "author", { parent: 4 });
  add(6, "new", { rig: other });
  add(7, "author", { parent: 6 });
  jobs.linkCreated();
  expect([1, 3, 4, 6].map((n) => jobs.getJob(id(n))?.rigUuid)).toEqual([uuid, null, null, other]);
});
