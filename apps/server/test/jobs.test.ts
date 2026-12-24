import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  apiErrorSchema,
  jobSchema,
  openWebNames,
  openWebNamesDigest,
  type Rig,
} from "@learn-rig/contract";
import { createBuildRepository, createJobRepository } from "@learn-rig/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { createPtyFactory } from "../src/jobs/pty.js";
import { JobRunner } from "../src/jobs/runner.js";
import { fixture, headers, token } from "./helpers/fixture.js";
import {
  buildState,
  commit,
  jobEnd,
  jobStart,
  type LogData,
  LogWriter,
  taskEnd,
  taskStart,
  writeLock,
} from "./helpers/job-logs.js";
import { fakePty } from "./helpers/pty.js";

let context: Awaited<ReturnType<typeof fixture>>;
let fake: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let uuid: string;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
let refresh: ReturnType<typeof vi.fn<(uuid: string) => Promise<void>>>;
let refreshSoon: ReturnType<typeof vi.fn<(uuid: string) => Promise<void>>>;
beforeEach(async () => {
  context = await fixture();
  fake = fakePty();
  uuid = context.cache.resolve("aws-mini").uuid;
  for (const log of Object.values(logger)) log.mockReset();
  refresh = vi.fn(async () => {});
  refreshSoon = vi.fn(async () => {});
  let id = 0;
  jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: ["rig-entry.js"] },
    newJobId: () => `01ARZ3NDEKTSV4RRFFQ69G5FA${++id}`,
    findRig: (uuid) => context.cache.rows.find((row) => row.uuid === uuid),
    loadedRig: (uuid) => context.cache.get(uuid)?.rig,
    refresh,
    refreshSoon,
    logger,
  });
});
afterEach(async () => {
  for (const { terminal } of fake.spawns) terminal.exit(1);
  await jobs.stopAll();
  await context.close();
  vi.useRealTimers();
});

function finalStatus(id: string) {
  return new Promise<void>((resolve) => {
    jobs.subscribe(id, (message) => {
      if (message.type === "status") resolve();
    });
  });
}
const at = "2026-12-15T00:00:00.000Z";

async function log(id: string, op: string, { status = "succeeded", args = {} } = {}) {
  const events = [
    {
      type: "job_start",
      op,
      opVersion: "1",
      origin: "shell",
      rig: { uuid, path: "paper" },
      args,
      concurrency: 1,
    },
    {
      type: "commit",
      sha: "a".repeat(40),
      scope: "node-id",
      taskId: "node-id",
      committedAt: at,
      paths: ["file"],
    },
    { type: "job_end", status, exitCode: status === "succeeded" ? 0 : 1, commits: 1, costUsd: 0 },
  ];
  await writeFile(
    join(context.home.layout.jobs, `${id}.jsonl`),
    `${events.map((data, seq) => JSON.stringify({ v: 1, jobId: id, seq, at, ...data })).join("\n")}\n`,
  );
}

it("starts a validated job with an argument array and records commits, output and Keep", async () => {
  const app = createApp({ port: 7317, token, jobs });
  const post = (url: string, body: object) =>
    app.request(url, { method: "POST", headers, body: JSON.stringify(body) });
  expect((await post("/api/jobs", { op: "new", rig: uuid, args: {} })).status).toBe(422);
  expect((await post("/api/jobs", { op: "quiz", rig: uuid, args: {} })).status).toBe(422);
  const result = await post("/api/jobs", {
    op: "revise",
    rig: uuid,
    args: { note: "-preserve -- literally", noResearch: true },
  });
  expect(result.status).toBe(202);
  const started = jobSchema.parse(await result.json());
  expect(started.status).toBe("running");
  expect(fake.spawns[0]?.args).toEqual([
    "rig-entry.js",
    "revise",
    context.cache.resolve(uuid).path,
    "--no-research",
    "--",
    "-preserve -- literally",
    `--job-id=${started.id}`,
  ]);
  expect(fake.spawns[0]?.options.env.LEARN_RIG_HOME).toBe(context.home.home.path);
  expect((await post("/api/jobs", { op: "approve", rig: uuid, args: {} })).status).toBe(409);
  const final = finalStatus(started.id);
  fake.spawns[0]?.terminal.output("terminal output");
  await log(started.id, "revise");
  fake.spawns[0]?.terminal.exit(1);
  await final;
  expect((await jobs.snapshot(started.id))?.output).toBe("terminal output");
  expect(refresh).toHaveBeenCalledWith(uuid);
  expect(jobs.require(started.id)).toMatchObject({
    status: "succeeded",
    decision: "pending",
    commits: [{ sha: "a".repeat(40) }],
  });
  expect((await post(`/api/jobs/${started.id}/ack`, {})).status).toBe(200);
  expect(jobs.require(started.id).decision).toBe("kept");
  expect((await post(`/api/jobs/${started.id}/ack`, {})).status).toBe(409);
});

describe("changes to a plan", () => {
  const topic = "subnets-and-routing";
  const send = (body: unknown, extra: Record<string, string | undefined> = {}) => {
    const sent = Object.entries({ ...headers, ...extra }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    );
    return createApp({ port: 7317, token, jobs, logger }).request("/api/jobs", {
      method: "POST",
      headers: Object.fromEntries(sent),
      body: JSON.stringify(body),
    });
  };
  const request = (edits: unknown, rig = uuid) => ({ op: "plan-edit", rig, args: { edits } });
  const add = (url: string) => ({ type: "add-page", topic, url });

  it("starts one process with a flag for each edit, in order", async () => {
    const response = await send(
      request([
        { type: "allow-site", site: "new.example.org" },
        add("https://new.example.org/a b?q=1&r=2"),
      ]),
    );
    expect(response.status).toBe(202);
    const job = jobSchema.parse(await response.json());
    expect(fake.spawns.map(({ args }) => args)).toEqual([
      [
        "rig-entry.js",
        "plan",
        "edit",
        context.cache.resolve(uuid).path,
        "--allow-site=new.example.org",
        `--add-page=${topic}=https://new.example.org/a%20b?q=1&r=2`,
        `--job-id=${job.id}`,
      ],
    ]);
  });

  it.each([
    ["an unknown edit", () => [{ type: "rename-topic", topic }]],
    ["an extra key", () => [{ type: "remove-topic", topic, force: true }]],
    ["learn-rig's own edit", () => [{ type: "contract-range", range: "^1.3.0" }]],
    ["a path as a topic", () => [{ type: "remove-topic", topic: "../../rig.yaml" }]],
    ["a NUL in an address", () => [add("https://www.example.org/\u0000")]],
    ["no edit", () => []],
    ["51 edits", () => Array.from({ length: 51 }, () => add("https://www.example.org/a"))],
    [
      "too much text",
      () => Array.from({ length: 20 }, () => add(`https://www.example.org/${"a".repeat(1900)}`)),
    ],
  ])("refuses %s without starting a process", async (_name, edits) => {
    expect((await send(request(edits()))).status).toBe(422);
    expect(fake.spawns).toEqual([]);
  });

  it("refuses a request without the token, from another site, or for no known course", async () => {
    const body = request([{ type: "remove-topic", topic }]);
    expect((await send(body, { authorization: undefined })).status).toBe(401);
    expect((await send(body, { origin: "http://other.invalid" })).status).toBe(403);
    expect((await send(request(body.args.edits, "C:/courses/paper"))).status).toBe(422);
    const unknown = "f0000000-0000-4000-8000-000000000000";
    expect((await send(request(body.args.edits, unknown))).status).toBe(409);
    expect(fake.spawns).toEqual([]);
  });

  it("names each edit the course can't take, before a process starts", async () => {
    const response = await send(
      request([
        { type: "allow-site", site: "new.example.org" },
        { type: "remove-page", topic: "nowhere", url: "https://www.example.org/a" },
        { type: "block-site", site: "docs.aws.amazon.com" },
      ]),
    );
    expect(response.status).toBe(409);
    const { error } = apiErrorSchema.parse(await response.json());
    expect(error.code).toBe("plan_edit_refused");
    expect(error.issues).toEqual([
      { path: "args.edits.1", code: "plan.topic.unknown", message: expect.any(String) },
      { path: "args.edits.2", code: "plan.site.cited", message: expect.any(String) },
    ]);
    expect(fake.spawns).toEqual([]);
    expect(jobs.list({ limit: 10 })).toEqual([]);
  });

  it("a revise always refreshes the course, because the jobs inside it make the commits", async () => {
    const job = jobs.start({ op: "revise", rig: uuid, args: { note: "More", noResearch: true } });
    expect(fake.spawns[0]?.args).toContain("--no-research");
    const final = finalStatus(job.id);
    fake.spawns[0]?.terminal.exit(0);
    await final;
    expect(refresh).toHaveBeenCalledWith(uuid);
  });

  it.each([
    ["plan-edit", 0],
    ["plan-edit", 1],
    ["research", 0],
    ["research", 1],
  ] as const)("reloads the course after %s with exit code %i", async (op, exitCode) => {
    const job = jobs.start(
      op === "research"
        ? { op, rig: uuid, args: {} }
        : { op, rig: uuid, args: { edits: [{ type: "allow-site", site: "new.example.org" }] } },
    );
    const final = finalStatus(job.id);
    expect(refresh).not.toHaveBeenCalled();
    fake.spawns[0]?.terminal.exit(exitCode);
    await final;
    expect(refresh).toHaveBeenCalledExactlyOnceWith(uuid);
  });

  it("starts research with a flag for each chapter", async () => {
    const rig = context.cache.get(uuid)?.rig as Rig;
    const names = openWebNames(rig, { for: "sources", chapters: ["networking"] });
    const args = { tracks: ["networking"], shareNames: await openWebNamesDigest(names) };
    const response = await send({ op: "research", rig: uuid, args });
    expect(response.status).toBe(202);
    expect(fake.spawns[0]?.args.slice(1, 5)).toEqual([
      "research",
      context.cache.resolve(uuid).path,
      "--track=networking",
      `--share-names=${args.shareNames}`,
    ]);
  });

  it.each([
    ["a path as a chapter", { tracks: ["../../rig.yaml"] }],
    ["a flag as a chapter", { tracks: ["--config=x"] }],
    ["an unknown argument", { command: "rm" }],
    ["a spending limit", { maxBudgetUsd: 100 }],
  ])("refuses research with %s without starting a process", async (_name, args) => {
    expect((await send({ op: "research", rig: uuid, args })).status).toBe(422);
    expect(fake.spawns).toEqual([]);
  });

  it("refuses research without the token, from another site, or for a path", async () => {
    const body = { op: "research", rig: uuid, args: {} };
    expect((await send(body, { authorization: undefined })).status).toBe(401);
    expect((await send(body, { origin: "http://other.invalid" })).status).toBe(403);
    expect((await send({ ...body, rig: "C:/courses/paper" })).status).toBe(422);
    expect(fake.spawns).toEqual([]);
  });

  it("keeps the learner's note and page addresses out of the log", async () => {
    const page = "https://www.example.org/private-page";
    const note = "My private reason";
    const bodies = [
      { op: "revise", rig: uuid, args: { note, noResearch: true } },
      request([{ type: "add-page", topic, url: page }]),
      { op: "revise", rig: uuid, args: { note, unknown: true } },
    ];
    for (const body of bodies) {
      const response = await send(body);
      if (response.status !== 202) continue;
      const { id } = jobSchema.parse(await response.json());
      const final = finalStatus(id);
      fake.spawns.at(-1)?.terminal.exit(1);
      await final;
    }
    expect(fake.spawns).toHaveLength(2);
    expect(logger.debug).toHaveBeenCalledWith(
      expect.objectContaining({ op: "revise" }),
      "job started",
    );
    const logged = JSON.stringify(Object.values(logger).map((log) => log.mock.calls));
    expect(logged).not.toContain("private");
  });
});

it("handles recorded failure and a successful revert", async () => {
  const failed = jobs.start({ op: "author", rig: uuid, args: { level: "L0" } });
  const final = finalStatus(failed.id);
  await log(failed.id, "author", { status: "failed" });
  fake.spawns[0]?.terminal.exit(0);
  await final;
  expect(jobs.require(failed.id)).toMatchObject({
    status: "failed",
    exitCode: 1,
    decision: "pending",
  });
  const revert = jobs.startRevert(failed.id);
  const reverted = finalStatus(revert.id);
  await log(revert.id, "revert", { args: { job: failed.id } });
  fake.spawns[1]?.terminal.exit(0);
  await reverted;
  expect(jobs.require(failed.id)).toMatchObject({ decision: "reverted", revertJobId: revert.id });
});

it("cancels with Ctrl+C, enforces the grace period and caps terminal history", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const running = jobs.start({ op: "author", rig: uuid, args: { level: "L0" } });
  const terminal = fake.spawns[0]?.terminal;
  if (!terminal) throw new Error("missing terminal");
  terminal.output("á".repeat(2 * 1024 * 1024));
  const snapshot = await jobs.snapshot(running.id);
  expect(snapshot?.truncated).toBe(true);
  expect(Buffer.byteLength(snapshot?.output ?? "")).toBe(2 * 1024 * 1024);
  expect(snapshot?.output.startsWith("á")).toBe(true);
  const finished = finalStatus(running.id);
  jobs.cancel(running.id);
  expect(terminal.inputs).toEqual(["\x03"]);
  await vi.advanceTimersByTimeAsync(9_999);
  expect(terminal.killed).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await finished;
  expect(terminal.killed).toBe(true);
  expect(jobs.require(running.id)).toMatchObject({ status: "cancelled", decision: null });
});

it("reconciles a stale running job and records a child crash with no job_end", async () => {
  const repo = createJobRepository(context.db, context.clock);
  const id = "01ARZ3NDEKTSV4RRFFQ69G5FAY";
  repo.insertShellJob({ id, op: "review", rigUuid: uuid, args: {} });
  repo.markRunning(id);
  await jobs.reconcile();
  expect(jobs.require(id).status).toBe("interrupted");
  const crash = jobs.start({ op: "author", rig: uuid, args: { level: "L0" } });
  const final = finalStatus(crash.id);
  fake.spawns[0]?.terminal.exit(71);
  await final;
  expect(jobs.require(crash.id)).toMatchObject({ status: "failed", exitCode: 71 });
  expect(refresh).not.toHaveBeenCalled();
});

it("limits the number of live jobs across different rigs", () => {
  let next = 0;
  const original = context.cache.resolve(uuid);
  const rows = Array.from({ length: 5 }, (_, index) => ({
    ...original,
    uuid: `f0000000-0000-4000-8000-00000000000${index}`,
  }));
  const insert = context.db.sqlite.prepare(
    "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper', 'Paper', ?, 'available', 0, 0)",
  );
  for (const row of rows) insert.run(row.uuid, row.path);
  jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: [] },
    newJobId: () => `01ARZ3NDEKTSV4RRFFQ69G5FA${++next}`,
    findRig: (uuid) => rows.find((row) => row.uuid === uuid),
    refresh,
    refreshSoon,
    logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  for (const row of rows.slice(0, 4)) jobs.start({ op: "approve", rig: row.uuid, args: {} });
  expect(() => jobs.start({ op: "approve", rig: rows[4]?.uuid, args: {} })).toThrow(
    "Four shell jobs are already running",
  );
  expect(fake.spawns).toHaveLength(4);
});

it("runs a real child through node-pty", async ({ skip }) => {
  const pty = await createPtyFactory().catch(() => undefined);
  if (!pty) return skip("node-pty unavailable");
  let output = "";
  const child = pty.spawn(process.execPath, ["-e", "console.log('terminal-ready')"], {
    cwd: context.folder,
    env: process.env,
    cols: 100,
    rows: 30,
  });
  child.onData((chunk) => {
    output += chunk;
  });
  const result = await new Promise<{ exitCode: number }>((resolve) => {
    child.onExit(resolve);
  });
  expect(result.exitCode).toBe(0);
  expect(output).toContain("terminal-ready");
});

it.runIf(process.platform === "win32")(
  "preserves a fully quoted note through a real Windows PTY",
  async ({ skip }) => {
    const pty = await createPtyFactory().catch(() => undefined);
    if (!pty) return skip("node-pty unavailable");
    const note = '"two words"';
    const helper =
      'console.log(JSON.stringify([process.env.LEARN_RIG_SHELL_JOB,Buffer.from(process.argv[1],"base64url").toString("utf8"),process.argv.length]))';
    const child = pty.spawn(
      process.execPath,
      ["-e", helper, "--", note, "--job-id=01ARZ3NDEKTSV4RRFFQ69G5FAV"],
      {
        cwd: context.folder,
        env: { ...process.env, LEARN_RIG_SHELL_JOB: "1" },
        cols: 100,
        rows: 30,
      },
    );
    let output = "";
    child.onData((chunk) => {
      output += chunk;
    });
    const result = await new Promise<{ exitCode: number }>((resolve) => {
      child.onExit(resolve);
    });
    expect(result.exitCode).toBe(0);
    expect(output).toContain(JSON.stringify(["encoded-revise", note, 3]));
  },
);

describe("saved work of a running job", () => {
  it("tells clients after the course was reloaded, not before", async () => {
    let ready = () => {};
    refreshSoon.mockImplementation(() => new Promise<void>((resolve) => (ready = resolve)));
    const { id } = jobs.start({
      op: "author",
      rig: uuid,
      args: { level: "L1", tracks: ["networking"] },
    });
    const seen: string[] = [];
    jobs.subscribe(id, (update) => seen.push(update.type));
    await new LogWriter(context.home, id).add(
      jobStart("author", uuid),
      commit("node:vpc-basics/L1", "a"),
      commit("node:nat-gateways/L1", "b"),
    );
    await vi.waitFor(() => expect(refreshSoon).toHaveBeenCalled());
    expect(refreshSoon).toHaveBeenCalledWith(uuid);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen).not.toContain("content");
    ready();
    await vi.waitFor(() => expect(seen).toContain("content"));
  });

  it("leaves the course alone while an answer is graded", async () => {
    const { id } = jobs.startGrade(
      {
        rig: uuid,
        scenario: "sc-one",
        submissionId: 1,
        roundId: 1,
        round: 1,
        expectHash: `sha256:${"a".repeat(64)}`,
        files: { submission: "a", out: "b" },
      },
      "01ARZ3NDEKTSV4RRFFQ69G5FAZ",
    );
    const events: string[] = [];
    jobs.subscribe(id, (update) => events.push(update.type));
    await new LogWriter(context.home, id).add(jobStart("grade", uuid), commit("grade"));
    await vi.waitFor(() => expect(events).toContain("event"));
    expect(refreshSoon).not.toHaveBeenCalled();
  });
});

describe("builds", () => {
  const send = (body: unknown) =>
    createApp({ port: 7317, token, jobs }).request("/api/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  const start = (args = {}) => jobs.start({ op: "build", rig: uuid, args });
  const revise = () => jobs.start({ op: "revise", rig: uuid, args: { note: "Shorter" } });
  const code = (work: () => unknown) => {
    try {
      work();
    } catch (error) {
      return (error as { code?: string }).code;
    }
    return "started";
  };
  const stored = (id: string) => createBuildRepository(context.db, context.clock).getBuild(id);

  it.each([
    [{}, undefined, []],
    [{ approve: true }, undefined, ["--approve"]],
    [
      { approve: true, pauseAfterPart: true, maxTotalUsd: 12.5 },
      { gitInit: true },
      ["--approve", "--pause-after-part", "--max-total-usd=12.5", "--git-init"],
    ],
    [{ approve: false, pauseAfterPart: false }, {}, []],
  ])("starts one process for %j", async (args, flags, expected) => {
    const response = await send({ op: "build", rig: uuid, args, ...(flags ? { flags } : {}) });
    expect(response.status).toBe(202);
    const job = jobSchema.parse(await response.json());
    expect(job.build).toMatchObject({ state: "running", latest: true, title: "AWS architecture" });
    expect(fake.spawns.map((spawn) => spawn.args)).toEqual([
      [
        "rig-entry.js",
        "build",
        context.cache.resolve(uuid).path,
        ...expected,
        `--job-id=${job.id}`,
      ],
    ]);
  });

  it.each([
    [{ level: "L0" }, undefined],
    [{ maxTotalUsd: 0 }, undefined],
    [{}, { concurrency: 2 }],
    [{}, { model: "any" }],
    [{}, { gitInit: false }],
  ])("refuses %j with flags %j", async (args, flags) => {
    const response = await send({ op: "build", rig: uuid, args, ...(flags ? { flags } : {}) });
    expect(response.status).toBe(422);
    expect(fake.spawns).toEqual([]);
  });

  it("keeps the course free unless a part runs", async () => {
    start();
    expect(code(start)).toBe("build_running");
    const lock = await writeLock(context.home, uuid, "01ARZ3NDEKTSV4RRFFQ69G5FAX");
    expect(code(revise)).toBe("rig_busy");
    // A lock of a process that is gone holds nothing.
    await writeLock(context.home, uuid, "01ARZ3NDEKTSV4RRFFQ69G5FAX", 2 ** 30);
    expect(code(revise)).toBe("started");
    await rm(lock);
    expect(code(revise)).toBe("rig_busy");
  });

  it("refuses a second build of a course that is built from a terminal", async () => {
    const lock = await writeLock(context.home, `build-${uuid}`, "01ARZ3NDEKTSV4RRFFQ69G5FAX");
    expect(code(start)).toBe("build_running");
    await rm(lock);
    expect(code(start)).toBe("started");
  });

  it("saves the state of its own builds, and gives a waiting one no slot", async () => {
    const build = start();
    expect(stored(build.id)?.state).toBe("running");
    const [row] = context.cache.rows;
    if (!row) throw new Error("missing course");
    const others = [1, 2, 3, 4].map((n) => `f0000000-0000-4000-8000-00000000000${n}`);
    vi.spyOn(context.cache, "rows", "get").mockReturnValue([
      row,
      ...others.map((id) => ({ ...row, uuid: id })),
    ]);
    const insert = context.db.sqlite.prepare(
      "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper', 'Paper', ?, 'available', 0, 0)",
    );
    for (const id of others) insert.run(id, row.path);
    const review = (rig: string) =>
      code(() => jobs.start({ op: "author", rig, args: { level: "L0" } }));
    expect(others.slice(0, 3).map(review)).toEqual(["started", "started", "started"]);
    expect(review(others[3] ?? "")).toBe("too_many_jobs");
    await new LogWriter(context.home, build.id).add(
      jobStart("build", uuid),
      buildState("waiting", "usage_limit", "2026-12-24T03:00:00.000Z"),
    );
    await vi.waitFor(() => expect(stored(build.id)?.state).toBe("waiting"));
    expect(jobs.require(build.id).build).toMatchObject({
      state: "waiting",
      reason: "usage_limit",
      continuesAt: Date.parse("2026-12-24T03:00:00.000Z"),
    });
    expect(review(others[3] ?? "")).toBe("started");
  });

  it("stops with Ctrl+C, and reloads the course although it has no commits itself", async () => {
    const build = start();
    jobs.cancel(build.id);
    expect(fake.spawns[0]?.terminal.inputs).toEqual(["\x03"]);
    const final = finalStatus(build.id);
    fake.spawns[0]?.terminal.exit(1);
    await final;
    expect(refresh).toHaveBeenCalledWith(uuid);
    expect(jobs.require(build.id)).toMatchObject({
      status: "cancelled",
      build: { state: "stopped", reason: "cancelled" },
    });
  });

  const childId = (n: number) => `01ARZ3NDEKTSV4RRFFQ69G5FB${n}`;
  /** Ends a build whose parts are these jobs, each with one commit unless its log says otherwise. */
  async function ended(op: "build" | "revise", parts: [op: string, ...LogData[]][]) {
    const parent = op === "build" ? start() : revise();
    for (const [index, [childOp, ...events]] of parts.entries())
      await new LogWriter(context.home, childId(index)).add(
        jobStart(childOp, uuid, { parent: parent.id, args: { phase: "l1-networking" } }),
        ...(events.length ? events : [commit("node:vpc-basics/L1", String(index))]),
        jobEnd(),
      );
    const running = jobs.require(parent.id);
    const final = finalStatus(parent.id);
    fake.spawns.at(-1)?.terminal.exit(0);
    await final;
    return { id: parent.id, running };
  }
  const decide = (id: string, decision: string) =>
    context.db.sqlite.prepare("UPDATE job SET decision = ? WHERE id = ?").run(decision, id);

  it.each(["build", "revise"] as const)("keeps or undoes a %s as one", async (op) => {
    const { id, running } = await ended(op, [["author"], ["assess"], ["author", taskEnd("rig")]]);
    expect(running.decision).toBeNull();
    const decision = () => jobs.require(id).decision;
    expect(decision()).toBe("pending");
    decide(childId(0), "kept");
    expect(decision()).toBe("pending");
    decide(childId(1), "reverted");
    expect(decision()).toBe("kept");
    decide(childId(0), "reverted");
    expect(decision()).toBe("reverted");
    decide(childId(1), "pending");
    jobs.acknowledge(id);
    expect(decision()).toBe("kept");
    expect(jobs.require(childId(0)).decision).toBe("reverted");
    expect(jobs.require(childId(1)).decision).toBe("kept");
    expect(jobs.require(childId(2)).decision).toBeNull();
    expect(code(() => jobs.acknowledge(id))).toBe("not_pending");
    expect(code(() => jobs.startRevert(id))).toBe("not_pending");
  });

  it("offers nothing for a build that only approved the plan", async () => {
    const { id } = await ended("build", [["approve"]]);
    expect(jobs.require(id).decision).toBeNull();
    expect(code(() => jobs.startRevert(id))).toBe("not_pending");
  });

  it("undoes every part with one job, and only when the build has ended", async () => {
    const live = start();
    expect(code(() => jobs.startRevert(live.id))).toBe("not_pending");
    const gone = finalStatus(live.id);
    fake.spawns[0]?.terminal.exit(0);
    await gone;
    const { id } = await ended("build", [["approve"], ["author"], ["assess"]]);
    const undo = jobs.startRevert(id);
    expect(fake.spawns.at(-1)?.args).toEqual([
      "rig-entry.js",
      "revert",
      id,
      `--rig=${context.cache.resolve(uuid).path}`,
      `--job-id=${undo.id}`,
    ]);
    const final = finalStatus(undo.id);
    await log(undo.id, "revert", { args: { job: id } });
    fake.spawns.at(-1)?.terminal.exit(0);
    await final;
    expect(refresh).toHaveBeenLastCalledWith(uuid);
    expect(jobs.require(id)).toMatchObject({ decision: "reverted", revertJobId: undo.id });
    expect([0, 1, 2].map((n) => jobs.require(childId(n)).decision)).toEqual([
      "pending",
      "reverted",
      "reverted",
    ]);
  });

  it("lists only jobs of their own, or the ones inside a job", async () => {
    const { id } = await ended("build", [["author"], ["assess"]]);
    const get = async (query: string) => {
      const response = await createApp({ port: 7317, token, jobs }).request(`/api/jobs?${query}`, {
        headers,
      });
      expect(response.status).toBe(query.includes("bad") ? 422 : 200);
      return query.includes("bad")
        ? []
        : jobSchema
            .array()
            .parse(await response.json())
            .map((job) => job.id);
    };
    expect(await get(`rig=${uuid}`)).toEqual([id]);
    expect(await get(`parent=${id}`)).toEqual([childId(1), childId(0)]);
    expect(await get("op=build")).toEqual([id]);
    expect(await get("op=author")).toEqual([]);
    expect(await get(`op=author&parent=${id}`)).toEqual([childId(0)]);
    await get("op=bad");
    await get("parent=bad");
  });

  it("shows a followed part's work", async () => {
    const build = start();
    await new LogWriter(context.home, build.id).add(jobStart("build", uuid), buildState("running"));
    await writeLock(context.home, uuid, childId(0));
    await new LogWriter(context.home, childId(0)).add(
      jobStart("author", uuid, { parent: build.id, args: { phase: "l1-networking" } }),
      taskStart("node:subnets-and-routing/L1"),
    );
    await vi.waitFor(
      () =>
        expect(jobs.require(build.id).build?.progress?.now).toMatchObject({
          topic: "Subnets and route tables",
        }),
      4000,
    );
  });
});
