import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { jobSchema } from "@learn-rig/contract";
import { createJobRepository } from "@learn-rig/store";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { createPtyFactory } from "../src/jobs/pty.js";
import { JobRunner } from "../src/jobs/runner.js";
import { fixture, headers, token } from "./helpers/fixture.js";
import { fakePty } from "./helpers/pty.js";

let context: Awaited<ReturnType<typeof fixture>>;
let fake: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let uuid: string;
let refresh: ReturnType<typeof vi.fn<(uuid: string) => Promise<void>>>;
beforeEach(async () => {
  context = await fixture();
  fake = fakePty();
  uuid = context.cache.resolve("aws-mini").uuid;
  refresh = vi.fn(async () => {});
  let id = 0;
  jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: ["rig-entry.js"] },
    newJobId: () => `01ARZ3NDEKTSV4RRFFQ69G5FA${++id}`,
    findRig: (uuid) => context.cache.rows.find((row) => row.uuid === uuid),
    refresh,
    logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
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
    args: { note: "-preserve -- literally" },
  });
  expect(result.status).toBe(202);
  const started = jobSchema.parse(await result.json());
  expect(started.status).toBe("running");
  expect(fake.spawns[0]?.args).toEqual([
    "rig-entry.js",
    "revise",
    context.cache.resolve(uuid).path,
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
