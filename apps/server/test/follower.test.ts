import { rm } from "node:fs/promises";
import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import {
  createBuildRepository,
  createJobRepository,
  importJobLogs,
  jobLiveness,
  processExists,
  saveJobLog,
} from "@learn-rig/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JobFollower, type JobFollowerOptions } from "../src/jobs/follower.js";
import { JobRunner } from "../src/jobs/runner.js";
import { fixture } from "./helpers/fixture.js";
import {
  buildState,
  commit,
  jobEnd,
  jobStart,
  LogWriter,
  minute,
  plan,
  taskEnd,
  taskId,
  taskStart,
  writeLock,
} from "./helpers/job-logs.js";
import { fakePty } from "./helpers/pty.js";

const BUILD = "01ARZ3NDEKTSV4RRFFQ69G5FA0";
const FIRST = "01ARZ3NDEKTSV4RRFFQ69G5FA1";
const SECOND = "01ARZ3NDEKTSV4RRFFQ69G5FA2";
const lesson = "node:subnets-and-routing/L1";
const other = "node:vpc-basics/L1";

let context: Awaited<ReturnType<typeof fixture>>;
let uuid: string;
let followers: JobFollower[];
let runners: JobRunner[];
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
beforeEach(async () => {
  vi.clearAllMocks();
  context = await fixture();
  uuid = context.cache.resolve("aws-mini").uuid;
  followers = [];
  runners = [];
});
afterEach(async () => {
  for (const follower of followers) await follower.stop();
  for (const runner of runners) await runner.stopAll();
  await context.close();
});

const log = (id: string) => new LogWriter(context.home, id);
const child = (phase = "l1-networking") =>
  jobStart("author", uuid, { parent: BUILD, args: { phase } });

/** A follower of a build from a terminal, with a clock that moves only when told. */
function follow(options: Partial<JobFollowerOptions> = {}) {
  const { db, clock, home } = context;
  const { jobs: jobsDir, locks: locksDir } = home.layout;
  const own = new Set<string>();
  const updates: Parameters<JobFollowerOptions["emit"]>[0][] = [];
  let time = 0;
  const liveJobs = () => jobLiveness({ locksDir, hostname: hostname(), isAlive: processExists });
  const reconcile = vi.fn(() =>
    importJobLogs(db, { jobsDir, clock, live: liveJobs, activeShell: own }),
  );
  const refreshSoon = vi.fn(async (_uuid: string) => {});
  const onEnd = vi.fn();
  const follower = new JobFollower({
    parent: { id: BUILD, op: "build", rigUuid: uuid },
    session: false,
    jobsDir,
    logger,
    reconcile,
    childJobs: () => createJobRepository(db, clock).childJobs(BUILD),
    liveJobs,
    claim: (id) => own.add(id),
    release: (id) => own.delete(id),
    saveChild: (id, events) => {
      saveJobLog(db, id, events, clock);
    },
    refreshSoon,
    emit: (update) => updates.push(update),
    onEnd,
    now: () => time,
    ...options,
  });
  followers.push(follower);
  return {
    follower,
    updates,
    own,
    reconcile,
    refreshSoon,
    onEnd,
    /** Looks again, `ms` later. */
    async tick(ms = 0) {
      time += ms;
      await follower.tick();
    },
  };
}
const job = (id: string) => createJobRepository(context.db, context.clock).getJob(id);

describe("JobFollower", () => {
  it("finds the running child, follows it, and goes on to the next one", async () => {
    await writeLock(context.home, `build-${uuid}`, BUILD);
    const lock = await writeLock(context.home, uuid, FIRST);
    const parent = log(BUILD);
    await parent.add(jobStart("build", uuid), buildState("running"));
    const first = log(FIRST);
    await first.add(child(), plan(lesson, other), taskStart(lesson));
    const { follower, updates, own, tick } = follow();
    await tick();
    expect(updates).toMatchObject([
      { type: "child", id: FIRST, events: [{ type: "job_start" }, {}, { type: "task_start" }] },
    ]);
    expect([...own]).toEqual([FIRST]);
    expect(follower.workNow()).toMatchObject({ action: "writing", node: "subnets-and-routing" });

    await first.add(taskEnd(lesson), jobEnd());
    await rm(lock);
    await tick(250);
    expect(updates.slice(1).map((update) => update.type)).toEqual(["event", "event", "child"]);
    expect(job(FIRST)?.status).toBe("succeeded");
    expect(own.size).toBe(0);
    expect(follower.child()).toBeUndefined();

    await writeLock(context.home, uuid, SECOND);
    await log(SECOND).add(child("networking-bosses"), taskStart(lesson));
    await tick(2000);
    expect(follower.child()?.id).toBe(SECOND);
    expect(updates.at(-1)).toMatchObject({ type: "child", id: SECOND });
  });

  it("counts a retried task once, and lets the import skip a followed job", async () => {
    await writeLock(context.home, `build-${uuid}`, BUILD);
    await writeLock(context.home, uuid, FIRST);
    await log(BUILD).add(jobStart("build", uuid));
    const first = log(FIRST);
    await first.add(child(), plan(lesson, other), taskStart(lesson));
    const { follower, tick, reconcile } = follow();
    await tick();
    const before = reconcile.mock.calls.length;
    await first.add(
      { type: "retry", taskId: taskId(lesson), attempt: 1, reason: "gates" },
      taskStart(lesson, 2),
      taskEnd(lesson),
    );
    await tick(250);
    expect(follower.history.childProgress(FIRST)).toEqual({ done: 1, total: 2 });
    expect(reconcile.mock.calls.length).toBe(before);
  });

  it("keeps only the latest tool of a running task, without its input", async () => {
    await writeLock(context.home, `build-${uuid}`, BUILD);
    await writeLock(context.home, uuid, FIRST);
    await log(BUILD).add(jobStart("build", uuid));
    const first = log(FIRST);
    await first.add(child(), taskStart(lesson));
    const { follower, updates, tick } = follow();
    await tick();
    const agent = (seq: number, event: object) =>
      ({
        type: "agent_event",
        taskId: taskId(lesson),
        attempt: 1,
        event: { seq, ...event },
      }) as Parameters<LogWriter["add"]>[0];
    const tool = { kind: "web_fetch", url: "https://docs.aws.amazon.com/vpc" };
    await first.add(
      agent(0, { type: "text", text: "secret" }),
      agent(1, { type: "tool_call", id: "a", tool: { kind: "file_read" }, input: "secret" }),
      agent(2, { type: "tool_call", id: "b", tool, input: { prompt: "secret" } }),
    );
    await tick(250);
    expect(JSON.stringify(updates)).not.toContain("secret");
    expect(updates.filter(({ type }) => type === "event")).toHaveLength(2);
    expect(
      follower.child()?.events.flatMap((e) => (e.type === "agent_event" ? [e.event] : [])),
    ).toEqual([{ type: "tool_call", seq: 2, id: "b", tool }]);
    expect(follower.workNow()).toMatchObject({ action: "reading", site: "docs.aws.amazon.com" });
  });

  it("reloads the course after a commit, and again after a task that put files back", async () => {
    await writeLock(context.home, `build-${uuid}`, BUILD);
    await writeLock(context.home, uuid, FIRST);
    await log(BUILD).add(jobStart("build", uuid));
    const first = log(FIRST);
    await first.add(child(), taskStart(lesson), taskEnd(lesson, "gates"));
    const { updates, tick, refreshSoon } = follow();
    await tick();
    // Nothing was read before the first commit, so nothing can be wrong.
    expect(refreshSoon).not.toHaveBeenCalled();
    let ready = () => {};
    refreshSoon.mockImplementation(() => new Promise<void>((resolve) => (ready = resolve)));
    await first.add(commit(other));
    await tick(250);
    expect(refreshSoon.mock.calls).toEqual([[uuid]]);
    expect(updates.some(({ type }) => type === "content")).toBe(false);
    ready();
    await sleep(0);
    expect(updates.at(-1)).toEqual({ type: "content", rig: uuid });
    expect(job(FIRST)?.commits).toMatchObject([{ scope: other }]);
    await first.add(taskEnd(lesson, "commit_failed"));
    await tick(250);
    expect(refreshSoon).toHaveBeenCalledTimes(2);
  });

  it("looks for a child every 2 seconds, and every 5 while the build waits", async () => {
    await writeLock(context.home, `build-${uuid}`, BUILD);
    const parent = log(BUILD);
    await parent.add(jobStart("build", uuid), buildState("running"));
    const { tick, reconcile } = follow();
    await tick();
    expect(reconcile).toHaveBeenCalledTimes(1);
    await tick(1900);
    expect(reconcile).toHaveBeenCalledTimes(1);
    await tick(100);
    expect(reconcile).toHaveBeenCalledTimes(2);
    await parent.add(buildState("waiting", "usage_limit", minute(60)));
    await tick(1);
    expect(reconcile).toHaveBeenCalledTimes(3);
    await tick(4900);
    expect(reconcile).toHaveBeenCalledTimes(3);
    await tick(100);
    expect(reconcile).toHaveBeenCalledTimes(4);
  });

  it("reads children that ended before it started, and leaves waiting out of their times", async () => {
    await writeLock(context.home, `build-${uuid}`, BUILD);
    await log(BUILD).add(
      jobStart("build", uuid),
      { ...buildState("waiting", "usage_limit", minute(30)), at: minute(10) },
      { ...buildState("running"), at: minute(30) },
    );
    await log(FIRST).add(
      child(),
      taskStart(lesson),
      taskEnd(lesson, undefined, minute(5)),
      taskStart(other),
      taskEnd(other, undefined, minute(35)),
      taskStart("node:nat-gateways/L1"),
      taskEnd("node:nat-gateways/L1", "budget_exceeded"),
      jobEnd("failed"),
    );
    const { follower, tick } = follow();
    await tick();
    expect(follower.child()).toBeUndefined();
    expect(follower.history.finishedAt()).toEqual([5 * 60_000, 15 * 60_000]);
    expect(follower.history.problems().failed).toMatchObject([
      { node: "nat-gateways", level: "L1", code: "budget_exceeded" },
    ]);
  });

  it("drops a child whose process is gone, and ends with a parent whose lock is gone", async () => {
    const buildLock = await writeLock(context.home, `build-${uuid}`, BUILD);
    const lock = await writeLock(context.home, uuid, FIRST);
    await log(BUILD).add(jobStart("build", uuid), buildState("running"));
    await log(FIRST).add(child(), taskStart(lesson));
    const { follower, own, updates, onEnd, tick } = follow();
    await tick();
    await rm(lock);
    await tick(4000);
    expect(own.has(FIRST)).toBe(true);
    await tick(1000);
    expect(own.has(FIRST)).toBe(false);
    expect(job(FIRST)?.status).toBe("interrupted");
    expect(updates.at(-1)).toMatchObject({ type: "child", id: FIRST });
    expect(onEnd).not.toHaveBeenCalled();
    await rm(buildLock);
    await tick(5000);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(follower.child()).toBeUndefined();
    await tick(5000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("warns once about a problem and tries again", async () => {
    await writeLock(context.home, `build-${uuid}`, BUILD);
    await log(BUILD).add(jobStart("build", uuid));
    const reconcile = vi.fn().mockRejectedValue(new Error("busy"));
    const { tick } = follow({ reconcile });
    await tick();
    await tick(2000);
    await tick(2000);
    expect(reconcile).toHaveBeenCalledTimes(3);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith({ jobId: BUILD }, "could not follow a job");
  });
});

describe("builds from a terminal", () => {
  function server() {
    const runner = new JobRunner({
      db: context.db,
      home: context.home,
      clock: context.clock,
      pty: fakePty().pty,
      rigCommand: { file: process.execPath, args: [] },
      newJobId: () => SECOND,
      findRig: (id) => context.cache.rows.find((row) => row.uuid === id),
      loadedRig: (id) => context.cache.get(id)?.rig,
      refresh: async () => {},
      refreshSoon: async () => {},
      logger,
    });
    runners.push(runner);
    return runner;
  }

  it("stay running and followed over a restart of the server while they wait", async () => {
    const lock = await writeLock(context.home, `build-${uuid}`, BUILD);
    await log(BUILD).add(
      jobStart("build", uuid, { args: { approve: false, pauseAfterPart: true } }),
      buildState("waiting", "usage_limit", minute(180)),
    );
    for (const _start of [1, 2]) {
      const runner = server();
      await runner.reconcile();
      expect(await runner.activeBuilds()).toMatchObject([
        {
          id: BUILD,
          state: "waiting",
          origin: "cli",
          pauseAfterPart: true,
          continuesAt: Date.parse(minute(180)),
        },
      ]);
      expect(logger.debug).toHaveBeenCalledWith({ jobId: BUILD, op: "build" }, "following a job");
      logger.debug.mockClear();
      await runner.stopAll();
    }
    await rm(lock);
    const runner = server();
    await runner.reconcile();
    expect(runner.require(BUILD)).toMatchObject({
      status: "interrupted",
      build: { state: "stopped", reason: "interrupted" },
    });
  });

  it("follow a new part, and show the build as ended when it is", async () => {
    const lock = await writeLock(context.home, `build-${uuid}`, BUILD);
    const parent = log(BUILD);
    await parent.add(jobStart("build", uuid), buildState("running"));
    const runner = server();
    await runner.reconcile();
    const seen: string[] = [];
    const stop = runner.watchChildren(BUILD, (update) => seen.push(update.type));
    const partLock = await writeLock(context.home, uuid, FIRST);
    const part = log(FIRST);
    await part.add(child(), plan(lesson), taskStart(lesson));
    await vi.waitFor(() => expect(seen).toEqual(["child"]), 4000);
    expect(runner.require(BUILD).build).toMatchObject({
      state: "running",
      progress: {
        part: { id: "l1-networking", number: 2, of: 3, done: 1, total: 2 },
        lessons: { done: 6, total: 7 },
        now: { action: "writing", topic: "Subnets and route tables", depth: "Working knowledge" },
      },
    });
    expect(runner.require(FIRST).progress).toMatchObject({ tasksPlanned: 1, tasksStarted: 1 });
    await part.add(taskEnd(lesson, "gates"), jobEnd("failed"));
    await rm(partLock);
    await parent.add(buildState("finished", "incomplete"), jobEnd("failed"));
    await rm(lock);
    await vi.waitFor(() => expect(runner.require(BUILD).status).toBe("failed"), 4000);
    expect(runner.require(BUILD).build).toMatchObject({
      state: "finished",
      reason: "incomplete",
      progress: { now: null, unwrittenCount: 1, unwritten: [{ reason: "checks" }] },
    });
    expect(createBuildRepository(context.db, context.clock).getBuild(BUILD)?.state).toBe(
      "finished",
    );
    expect(seen.at(-1)).toBe("child");
    stop();
  });
});
