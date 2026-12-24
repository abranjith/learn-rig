import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createJobRepository,
  importJobLogs,
  jobLiveness,
  openDatabase,
  summarizeJobLog,
} from "../../src/index.js";

const first = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const second = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
const third = "01ARZ3NDEKTSV4RRFFQ69G5FAX";
const uuid = "6a1c5601-2a1d-4ae8-b461-18b502ac55e0";
const at = "2026-12-15T00:00:00.000Z";
const clock = () => Date.parse(at);
const event = (jobId: string, seq: number, data: object) =>
  JSON.stringify({ v: 1, jobId, seq, at, ...data });
const start = (id: string, op = "author", args = {}) =>
  event(id, 0, {
    type: "job_start",
    op,
    opVersion: "1",
    origin: "cli",
    rig: { path: "paper" },
    args,
    concurrency: 1,
  });
const end = (id: string, status = "succeeded", rigUuid?: string) =>
  event(id, 2, {
    type: "job_end",
    status,
    exitCode: status === "succeeded" ? 0 : 1,
    commits: 1,
    costUsd: 0,
    rigUuid,
  });
const commit = (id: string) =>
  event(id, 1, {
    type: "commit",
    sha: "a".repeat(40),
    scope: "node",
    taskId: "node",
    committedAt: at,
    paths: ["node.md"],
  });

it("summarizes final, cancelled and interrupted logs and tolerates an incomplete tail", () => {
  for (const status of ["succeeded", "failed", "cancelled"]) {
    const parsed = parseJobLog(
      [start(first), commit(first), end(first, status), '{"type":'].join("\n"),
    );
    expect(parsed.truncatedTail).toBe(true);
    expect(summarizeJobLog(parsed.events)).toMatchObject({
      origin: "cli",
      op: "author",
      final: { status },
      commits: [{ sha: "a".repeat(40), scope: "node" }],
    });
  }
  expect(summarizeJobLog(parseJobLog(start(first)).events)?.final).toBeUndefined();
  expect(summarizeJobLog(parseJobLog(end(first)).events)).toBeUndefined();
});

it("counts every planned task, and a retried task once", () => {
  const task = (seq: number, taskId: string, attempt: number) =>
    event(first, seq, { type: "task_start", taskId, scope: `node:${taskId}`, attempt });
  const ended = event(first, 8, { type: "task_end", taskId: "one", status: "succeeded" });
  const plan = event(first, 1, {
    type: "job_plan",
    tasks: ["one", "two", "three"].map((taskId) => ({ taskId, scope: `node:${taskId}` })),
  });
  const progress = (lines: string[]) =>
    summarizeJobLog(parseJobLog(`${lines.join("\n")}\n`).events)?.progress;
  const work = [task(2, "one", 1), task(3, "one", 2), task(4, "two", 1), ended];
  expect(progress([start(first), plan])).toMatchObject({ tasksPlanned: 3, tasksStarted: 0 });
  expect(progress([start(first), plan, ...work])).toMatchObject({
    tasksPlanned: 3,
    tasksStarted: 2,
    tasksEnded: 1,
  });
  // A log from before `job_plan`: only what was seen.
  expect(progress([start(first), ...work])).toMatchObject({ tasksPlanned: 2, tasksStarted: 2 });
});

it("a web_page event changes nothing in the summary", () => {
  const page = event(first, 1, {
    type: "web_page",
    taskId: "node",
    attempt: 1,
    url: "https://docs.example.com/",
    hops: [{ host: "docs.example.com", contacted: true }],
    ok: false,
    problem: { code: "http_status", message: "404" },
  });
  const summary = (lines: string[]) => {
    const parsed = parseJobLog(lines.join("\n"));
    expect(parsed.invalidLines).toEqual([]);
    return summarizeJobLog(parsed.events);
  };
  expect(summary([start(first), page, commit(first), end(first)])).toEqual(
    summary([start(first), commit(first), end(first)]),
  );
});

it("reconciles live, interrupted, committed and reverted jobs across repeated imports", async () => {
  const folder = await mkdtemp(join(tmpdir(), "learn-rig-jobs-"));
  const db = openDatabase(folder);
  try {
    await writeFile(
      join(folder, `${first}.jsonl`),
      [start(first, "new"), "broken", commit(first), end(first, "succeeded", uuid)].join("\n"),
    );
    await writeFile(
      join(folder, `${second}.jsonl`),
      [start(second, "revert", { job: first }), end(second)].join("\n"),
    );
    await writeFile(join(folder, `${third}.jsonl`), start(third));
    const warnings: string[] = [];
    const sync = (live: string[] = []) =>
      importJobLogs(db, {
        jobsDir: folder,
        clock,
        live: new Set(live),
        warn: (id) => warnings.push(id),
      });
    const repo = createJobRepository(db, clock);
    expect((await sync([third])).imported).toBe(3);
    expect(warnings).toEqual([first]);
    expect(repo.getJob(third)?.status).toBe("running");
    expect((await sync([third])).imported).toBe(0);
    expect(warnings).toEqual([first]);
    await writeFile(
      join(folder, `${first}.jsonl`),
      [start(first, "new"), "broken again", commit(first), end(first, "succeeded", uuid)].join(
        "\n",
      ),
    );
    await sync([third]);
    expect(warnings).toEqual([first, first]);
    expect(repo.getJob(first)).toMatchObject({
      rigUuid: null,
      decision: "reverted",
      revertJobId: second,
    });
    expect(repo.acknowledge(first)).toBe(false);
    db.sqlite
      .prepare(
        "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper', 'Paper', '/paper', 'available', 0, 0)",
      )
      .run(uuid);
    expect((await sync()).imported).toBe(2);
    expect(repo.getJob(third)?.status).toBe("interrupted");
    expect(repo.getJob(first)?.rigId).toBe("paper");
    expect((await sync()).imported).toBe(0);
    expect(repo.listJobs({ limit: 2 }).map(({ id }) => id)).toEqual([third, second]);
    expect(repo.listJobs({ limit: 2, before: second }).map(({ id }) => id)).toEqual([first]);
  } finally {
    db.close();
    await rm(folder, { recursive: true, force: true });
  }
});

describe("a job with a parent", () => {
  let folder: string;
  let db: ReturnType<typeof openDatabase>;
  const child = (id: string, parent: string) =>
    [
      event(id, 0, {
        type: "job_start",
        op: "research",
        opVersion: "1",
        origin: "cli",
        rig: { path: "paper", uuid },
        parent,
        args: {},
        concurrency: 1,
      }),
      end(id),
    ].join("\n");
  const parentOf = (id: string) => createJobRepository(db, clock).getJob(id)?.parentJobId;
  const log = (id: string, text: string) => writeFile(join(folder, `${id}.jsonl`), text);
  const sync = () => importJobLogs(db, { jobsDir: folder, clock, live: new Set() });
  const parentLog = [start(first, "new"), end(first, "succeeded", uuid)].join("\n");

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "learn-rig-parents-"));
    db = openDatabase(folder);
    db.sqlite
      .prepare(
        "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper', 'Paper', '/paper', 'available', 0, 0)",
      )
      .run(uuid);
  });
  afterEach(async () => {
    db.close();
    await rm(folder, { recursive: true, force: true });
  });

  it.each([
    ["parent written first", [first, second, third]],
    ["children written first", [third, second, first]],
  ])("is linked whatever the order of the files (%s)", async (_name, order) => {
    for (const id of order) await log(id, id === first ? parentLog : child(id, first));
    expect((await sync()).imported).toBe(3);
    expect([first, second, third].map(parentOf)).toEqual([null, first, first]);
    expect((await sync()).imported).toBe(0);
  });

  it("is linked on a later import when the parent's log appears", async () => {
    await log(second, child(second, first));
    await sync();
    expect(parentOf(second)).toBeNull();
    await log(first, parentLog);
    expect((await sync()).imported).toBe(2);
    expect(parentOf(second)).toBe(first);
    expect((await sync()).imported).toBe(0);
  });

  it("never links a job to itself or to another child", async () => {
    await log(first, child(first, first));
    await log(second, child(second, first));
    await log(third, child(third, second));
    await sync();
    expect([first, second, third].map(parentOf)).toEqual([null, first, null]);
  });
});

it("recognizes local and foreign locks while ignoring stale or malformed ones", async () => {
  const folder = await mkdtemp(join(tmpdir(), "learn-rig-locks-"));
  try {
    const locksDir = join(folder, "locks");
    await mkdir(locksDir);
    for (const [name, jobId, hostname, pid] of [
      ["one", first, "local", 1],
      ["two", second, "local", 2],
      ["three", third, "foreign", 3],
    ] as const) {
      await writeFile(
        join(locksDir, `${name}.lock`),
        JSON.stringify({ jobId, hostname, pid, op: "author", startedAt: at }),
      );
    }
    await writeFile(join(locksDir, "broken.lock"), "broken");
    expect(await jobLiveness({ locksDir, hostname: "local", isAlive: (pid) => pid === 2 })).toEqual(
      new Set([second, third]),
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("skips a job that could not start without a warning, however often it looks", async () => {
  const folder = await mkdtemp(join(tmpdir(), "learn-rig-jobs-"));
  const db = openDatabase(folder);
  try {
    const repo = createJobRepository(db, clock);
    repo.insertShellJob({ id: first, op: "new", rigUuid: null, args: { id: "tea" } });
    repo.finishJob(first, { status: "failed", exitCode: 3, endedAt: new Date(at) });
    const before = repo.getJob(first);
    const problem = event(first, 0, { type: "job_problem", code: "agent_missing" });
    await writeFile(join(folder, `${first}.jsonl`), `${problem}\n`);
    await writeFile(join(folder, `${second}.jsonl`), "");
    const warnings: string[] = [];
    const sync = () =>
      importJobLogs(db, {
        jobsDir: folder,
        clock,
        live: new Set(),
        warn: (id) => warnings.push(id),
      });
    expect(await sync()).toEqual({ imported: 0, skipped: 2 });
    await sync();
    // An empty log still gets its warning.
    expect(warnings).toEqual([second, second]);
    expect(repo.getJob(first)).toEqual(before);
  } finally {
    db.close();
    await rm(folder, { recursive: true, force: true });
  }
});
