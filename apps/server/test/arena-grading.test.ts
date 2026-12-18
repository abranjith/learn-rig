import { mkdir, readdir, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { GradeOutcome, GradeResult } from "@learn-rig/contract";
import { createArenaRepository, createJobRepository, readProgressEvents } from "@learn-rig/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import {
  type ArenaGrading,
  createArenaGrading,
  prepareGrading,
  readOutcome,
  STALE_GRADING_MS,
  type StartRoundInput,
} from "../src/arena/grading.js";
import { ApiError } from "../src/errors.js";
import { JobRunner } from "../src/jobs/runner.js";
import { fixture, headers, token } from "./helpers/fixture.js";
import { fakePty } from "./helpers/pty.js";

const SCENARIO = "sc-three-tier-network";
const NODE = "networking-boss";
const SECTIONS = { layout: "SECRET-LAYOUT", routing: "SECRET-ROUTING", failure: "SECRET-FAIL" };
const posix = process.platform !== "win32";

let context: Awaited<ReturnType<typeof fixture>>;
let fake: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let grading: ArenaGrading;
let uuid: string;
let hash: string;
type LogMock = ReturnType<typeof vi.fn<(...args: unknown[]) => void>>;
let logger: { debug: LogMock; warn: LogMock; error: LogMock };
let nextId: number;

function runner(findRig = (id: string) => context.cache.rows.find((row) => row.uuid === id)) {
  return new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: ["rig-entry.js"] },
    newJobId,
    findRig,
    refresh: async () => {},
    logger,
    onFinish: (job, request) => grading.onJobFinish(job, request),
  });
}
function newJobId() {
  nextId++;
  return `01ARZ3NDEKTSV4RRFFQ69G5F${String(nextId).padStart(2, "0")}`;
}

beforeEach(async () => {
  context = await fixture();
  fake = fakePty();
  uuid = context.cache.resolve("aws-mini").uuid;
  hash = context.db.sqlite
    .prepare("SELECT content_hash FROM idx_practice_item WHERE rig_uuid = ? AND item_id = ?")
    .pluck()
    .get(uuid, SCENARIO) as string;
  logger = {
    debug: vi.fn<(...args: unknown[]) => void>(),
    warn: vi.fn<(...args: unknown[]) => void>(),
    error: vi.fn<(...args: unknown[]) => void>(),
  };
  nextId = 0;
  jobs = runner();
  grading = createArenaGrading({
    db: context.db,
    home: context.home,
    jobs,
    clock: context.clock,
    logger,
    newJobId,
  });
});
afterEach(async () => {
  for (const { terminal } of fake.spawns) terminal.exit(1);
  await jobs.stopAll();
  await context.close();
});

function arena() {
  return createArenaRepository(context.db, context.clock);
}

function submit(): StartRoundInput {
  const submission = arena().createSubmission({
    rigUuid: uuid,
    scenarioItemId: SCENARIO,
    nodeId: NODE,
    contentHash: hash,
    sections: SECTIONS,
  });
  const round = submission.rounds[0];
  if (round === undefined) throw new Error("no round");
  return {
    rigUuid: uuid,
    scenario: SCENARIO,
    submissionId: submission.id,
    roundId: round.id,
    round: 1,
    expectHash: hash,
    submission: { sections: SECTIONS },
  };
}

function finalStatus(id: string) {
  return new Promise<void>((resolve) => {
    jobs.subscribe(id, (message) => {
      if (message.type === "status") resolve();
    });
  });
}

function gradeFor(met: readonly string[]): GradeResult {
  const dims = [
    {
      id: "isolation",
      label: "Isolation",
      props: [
        ["private-tiers", 2],
        ["public-lb", 1],
      ],
    },
    { id: "resilience", label: "Resilience", props: [["two-zones", 2]] },
    { id: "routing", label: "Routing", props: [["egress", 1]] },
  ] as const;
  const dimensions = dims.map((d) => {
    const properties = d.props.map(([id, points]) => ({
      id,
      text: `${id} text`,
      points,
      met: met.includes(id),
      carried: false,
      evidence: [],
    }));
    const score = properties.filter((p) => p.met).reduce((s, p) => s + p.points, 0);
    return {
      id: d.id,
      label: d.label,
      score,
      maxScore: properties.reduce((s, p) => s + p.points, 0),
      properties,
    };
  });
  const score = dimensions.reduce((s, d) => s + d.score, 0);
  return {
    version: 1,
    scenario: { id: SCENARIO, contentHash: hash },
    round: 1,
    dimensions,
    score,
    maxScore: 6,
    passPoints: 4,
    passed: score >= 4,
    summary: "s",
    gaps: [],
    followUps: [{ n: 1, question: "q?", properties: ["public-lb"] }],
    grader: { opVersion: "1.0.0", agent: "claude-code", agentVersion: "2", model: "agent-default" },
  };
}

/** The `--out=` path the job was given. */
function outPath(spawn = 0): string {
  const flag = fake.spawns[spawn]?.args.find((arg) => arg.startsWith("--out="));
  if (flag === undefined) throw new Error("no --out");
  return flag.slice("--out=".length);
}

async function finishWith(id: string, outcome: GradeOutcome | string | undefined, exitCode = 0) {
  if (outcome !== undefined) {
    await writeFile(outPath(), typeof outcome === "string" ? outcome : JSON.stringify(outcome));
  }
  const done = finalStatus(id);
  fake.spawns[0]?.terminal.exit(exitCode);
  await done;
}

const gradingDir = (id: string) => join(context.home.layout.grading, id);
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );
const roundOf = (input: StartRoundInput) =>
  arena()
    .getSubmission(input.submissionId)
    ?.rounds.find((round) => round.id === input.roundId);
const allLogs = () =>
  JSON.stringify([logger.debug.mock.calls, logger.warn.mock.calls, logger.error.mock.calls]);

describe("prepareGrading and readOutcome", () => {
  it("writes the answer files privately and returns the out path", async () => {
    const files = await prepareGrading(context.home, "01ARZ3NDEKTSV4RRFFQ69G5FZZ", {
      submission: { sections: SECTIONS },
      followUp: { round1: gradeFor([]), answers: [{ question: 1, text: "SECRET-FOLLOWUP" }] },
    });
    const dir = gradingDir("01ARZ3NDEKTSV4RRFFQ69G5FZZ");
    expect(files).toEqual({
      submission: join(dir, "submission.json"),
      followUp: join(dir, "followup.json"),
      out: join(dir, "outcome.json"),
    });
    expect(JSON.parse(await readFile(files.submission, "utf8"))).toEqual({ sections: SECTIONS });
    expect(JSON.parse(await readFile(files.followUp ?? "", "utf8")).answers).toEqual([
      { question: 1, text: "SECRET-FOLLOWUP" },
    ]);
    expect(await exists(files.out)).toBe(false);
    if (posix) {
      expect((await stat(dir)).mode & 0o777).toBe(0o700);
      expect((await stat(files.submission)).mode & 0o777).toBe(0o600);
      expect((await stat(files.followUp ?? "")).mode & 0o777).toBe(0o600);
    }
  });

  it("leaves out the follow-up file for round 1 and refuses a reused job id", async () => {
    const files = await prepareGrading(context.home, "01ARZ3NDEKTSV4RRFFQ69G5FZY", {
      submission: { sections: SECTIONS },
    });
    expect(files.followUp).toBeUndefined();
    expect(await readdir(gradingDir("01ARZ3NDEKTSV4RRFFQ69G5FZY"))).toEqual(["submission.json"]);
    await expect(
      prepareGrading(context.home, "01ARZ3NDEKTSV4RRFFQ69G5FZY", { submission: { sections: {} } }),
    ).rejects.toThrow();
  });

  it("reads a missing, broken, invalid or oversized outcome as interrupted", async () => {
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FZX";
    const onInvalid = vi.fn();
    expect(await readOutcome(context.home, id, onInvalid)).toMatchObject({
      ok: false,
      error: { code: "interrupted" },
    });
    expect(onInvalid).not.toHaveBeenCalled();
    await mkdir(gradingDir(id), { recursive: true });
    const out = join(gradingDir(id), "outcome.json");
    await writeFile(out, "{not json SECRET");
    expect((await readOutcome(context.home, id, onInvalid)).ok).toBe(false);
    expect(onInvalid).toHaveBeenLastCalledWith(["(json)"]);
    await writeFile(out, JSON.stringify({ ok: true, result: { version: 1, summary: "SECRET" } }));
    expect((await readOutcome(context.home, id, onInvalid)).ok).toBe(false);
    expect(JSON.stringify(onInvalid.mock.calls)).not.toContain("SECRET");
    await writeFile(out, "x".repeat(1024 * 1024 + 1));
    expect((await readOutcome(context.home, id, onInvalid)).ok).toBe(false);
    expect(onInvalid).toHaveBeenLastCalledWith(["(size)"]);
    const valid: GradeOutcome = { ok: false, error: { code: "agent_failed", message: "m" } };
    await writeFile(out, JSON.stringify(valid));
    expect(await readOutcome(context.home, id)).toEqual(valid);
  });
});

describe("startRound and the job's end", () => {
  it("starts a grade job with file flags only, then stores the grade and removes the files", async () => {
    const input = submit();
    const job = await grading.startRound(input);
    expect(job).toMatchObject({ op: "grade", status: "running", rigUuid: uuid });
    expect(job.args).toEqual({ scenario: SCENARIO, submission: input.submissionId, round: 1 });
    const dir = gradingDir(job.id);
    expect(fake.spawns[0]?.args).toEqual([
      "rig-entry.js",
      "grade",
      context.cache.resolve(uuid).path,
      `--scenario=${SCENARIO}`,
      `--submission=${join(dir, "submission.json")}`,
      `--expect-hash=${hash}`,
      `--out=${join(dir, "outcome.json")}`,
      `--job-id=${job.id}`,
    ]);
    expect(JSON.stringify(fake.spawns[0]?.args)).not.toContain("SECRET");
    expect(roundOf(input)).toMatchObject({ status: "grading", jobId: job.id });

    await finishWith(job.id, { ok: true, result: gradeFor(["private-tiers", "two-zones"]) });
    expect(roundOf(input)).toMatchObject({ status: "graded", score: 4 });
    expect(
      readProgressEvents(context.db).events.filter((event) => event.type === "scenario_graded"),
    ).toHaveLength(1);
    expect(await exists(dir)).toBe(false);
    expect(jobs.require(job.id).status).toBe("succeeded");
    expect(allLogs()).not.toContain("SECRET");
  });

  it("fails the round with the outcome's error code", async () => {
    const input = submit();
    const job = await grading.startRound(input);
    await finishWith(
      job.id,
      { ok: false, error: { code: "agent_unavailable", message: "Claude Code is not installed" } },
      3,
    );
    expect(roundOf(input)).toMatchObject({
      status: "failed",
      failure: { code: "agent_unavailable", message: "Claude Code is not installed" },
    });
    expect(await exists(gradingDir(job.id))).toBe(false);
  });

  it("fails the round as interrupted when the job left no outcome", async () => {
    const input = submit();
    const job = await grading.startRound(input);
    await finishWith(job.id, undefined, 1);
    expect(roundOf(input)).toMatchObject({ status: "failed", failure: { code: "interrupted" } });
    expect(await exists(gradingDir(job.id))).toBe(false);
  });

  it("warns with issue paths only when the outcome is invalid", async () => {
    const input = submit();
    const job = await grading.startRound(input);
    await finishWith(job.id, JSON.stringify({ ok: true, result: { summary: "SECRET-SUMMARY" } }));
    expect(roundOf(input)).toMatchObject({ status: "failed", failure: { code: "interrupted" } });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: job.id, paths: expect.any(Array) }),
      "invalid grade outcome",
    );
    expect(allLogs()).not.toContain("SECRET");
  });

  it("fails a grade that does not fit its round", async () => {
    const input = submit();
    const job = await grading.startRound(input);
    const result = {
      ...gradeFor(["egress"]),
      scenario: { id: "sc-other-scenario", contentHash: hash },
    };
    await finishWith(job.id, { ok: true, result });
    expect(roundOf(input)).toMatchObject({ status: "failed" });
    expect(logger.warn).toHaveBeenCalledWith(
      { roundId: input.roundId },
      "a grade did not fit its round",
    );
  });

  it("records a stopped job as interrupted", async () => {
    const input = submit();
    const job = await grading.startRound(input);
    const done = finalStatus(job.id);
    jobs.cancel(job.id);
    fake.spawns[0]?.terminal.exit(130);
    await done;
    expect(jobs.require(job.id).status).toBe("cancelled");
    expect(roundOf(input)).toMatchObject({
      status: "failed",
      failure: { code: "interrupted", message: "grading was stopped" },
    });
  });

  it("neither waits for nor blocks an author job on the same rig", async () => {
    jobs.start({ op: "author", rig: uuid, args: { level: "L0" } });
    const input = submit();
    const job = await grading.startRound(input);
    expect(job.status).toBe("running");
    const ended = Promise.all(jobs.list({ limit: 10 }).map((each) => finalStatus(each.id)));
    for (const { terminal } of fake.spawns) terminal.exit(1);
    await ended;
    expect(roundOf(input)).toMatchObject({ status: "failed" });

    arena().retryRound(input.roundId);
    await grading.startRound(input);
    expect(() => jobs.start({ op: "author", rig: uuid, args: { level: "L0" } })).not.toThrow();
    expect(fake.spawns).toHaveLength(4);
  });

  it("fails the round and removes the files when the job cannot start", async () => {
    let started = 0;
    const original = context.cache.resolve(uuid);
    const rows = Array.from({ length: 4 }, (_, index) => ({
      ...original,
      uuid: `f0000000-0000-4000-8000-00000000000${index}`,
    }));
    const insert = context.db.sqlite.prepare(
      "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper2', 'Paper', ?, 'available', 0, 0)",
    );
    for (const row of rows) insert.run(row.uuid, row.path);
    jobs = runner((id) => [...context.cache.rows, ...rows].find((row) => row.uuid === id));
    grading = createArenaGrading({
      db: context.db,
      home: context.home,
      jobs,
      clock: context.clock,
      logger,
      newJobId,
    });
    for (const row of rows) {
      jobs.start({ op: "approve", rig: row.uuid, args: {} });
      started++;
    }
    expect(started).toBe(4);
    const input = submit();
    const error = await grading.startRound(input).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "too_many_jobs" });
    expect(roundOf(input)).toMatchObject({ status: "failed", failure: { code: "interrupted" } });
    expect(await readdir(context.home.layout.grading)).toEqual([]);
  });

  it("fails the round as rig_unavailable when the rig is gone", async () => {
    jobs = runner(() => undefined);
    grading = createArenaGrading({
      db: context.db,
      home: context.home,
      jobs,
      clock: context.clock,
      logger,
      newJobId,
    });
    const input = submit();
    await expect(grading.startRound(input)).rejects.toMatchObject({ code: "rig_unavailable" });
    expect(roundOf(input)).toMatchObject({
      status: "failed",
      failure: { code: "rig_unavailable" },
    });
    expect(await readdir(context.home.layout.grading)).toEqual([]);
  });

  it("refuses a grade job through POST /api/jobs", async () => {
    const app = createApp({ port: 7317, token, jobs });
    const response = await app.request("/api/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ op: "grade", rig: uuid, args: { scenario: SCENARIO } }),
    });
    expect(response.status).toBe(422);
    expect(fake.spawns).toHaveLength(0);
  });
});

describe("reconcile", () => {
  it("ingests a finished job's outcome, fails a lost one and removes old folders", async () => {
    const repo = createJobRepository(context.db, context.clock);
    const store = arena();
    // A round whose job finished while the server was down, with its outcome file.
    const done = submit();
    const doneJob = "01ARZ3NDEKTSV4RRFFQ69G5F90";
    repo.insertShellJob({ id: doneJob, op: "grade", rigUuid: uuid, args: {} });
    repo.markRunning(doneJob);
    store.markGrading(done.roundId, doneJob);
    await mkdir(gradingDir(doneJob), { recursive: true });
    await writeFile(
      join(gradingDir(doneJob), "outcome.json"),
      JSON.stringify({ ok: true, result: gradeFor(["private-tiers", "public-lb", "egress"]) }),
    );
    await jobs.reconcile();
    expect(jobs.require(doneJob).status).toBe("interrupted");

    // Leftovers: a folder with no job, and an old folder of a still-running job.
    await mkdir(gradingDir("01ARZ3NDEKTSV4RRFFQ69G5F91"), { recursive: true });
    const oldJob = "01ARZ3NDEKTSV4RRFFQ69G5F92";
    repo.insertShellJob({ id: oldJob, op: "grade", rigUuid: uuid, args: {} });
    repo.markRunning(oldJob);
    await mkdir(gradingDir(oldJob), { recursive: true });
    const old = new Date(Date.now() - STALE_GRADING_MS - 60_000);
    await utimes(gradingDir(oldJob), old, old);
    const liveJob = "01ARZ3NDEKTSV4RRFFQ69G5F93";
    repo.insertShellJob({ id: liveJob, op: "grade", rigUuid: uuid, args: {} });
    repo.markRunning(liveJob);
    await mkdir(gradingDir(liveJob), { recursive: true });

    grading = createArenaGrading({
      db: context.db,
      home: context.home,
      jobs,
      clock: Date.now,
      logger,
      newJobId,
    });
    expect(await grading.reconcile()).toEqual({ ingested: 1, removed: 3 });
    expect(roundOf(done)).toMatchObject({ status: "graded", score: 4 });
    expect(await readdir(context.home.layout.grading)).toEqual([liveJob]);
  });

  it("fails a round left grading whose job left no outcome, and keeps a running one", async () => {
    const repo = createJobRepository(context.db, context.clock);
    const lost = submit();
    const lostJob = "01ARZ3NDEKTSV4RRFFQ69G5F94";
    repo.insertShellJob({ id: lostJob, op: "grade", rigUuid: uuid, args: {} });
    repo.finishJob(lostJob, { status: "failed", exitCode: 1, endedAt: new Date(context.clock()) });
    arena().markGrading(lost.roundId, lostJob);
    expect(await grading.reconcile()).toEqual({ ingested: 1, removed: 0 });
    expect(roundOf(lost)).toMatchObject({ status: "failed", failure: { code: "interrupted" } });
    await mkdir(context.home.layout.grading, { recursive: true });
    expect(await grading.reconcile()).toEqual({ ingested: 0, removed: 0 });
  });

  it("fails a pending round that never got a job", async () => {
    const pending = submit();
    expect(await grading.reconcile()).toMatchObject({ ingested: 1 });
    expect(roundOf(pending)).toMatchObject({ status: "failed", failure: { code: "interrupted" } });
  });
});
