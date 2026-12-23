import { rm, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import {
  createBuildRepository,
  importJobLogs,
  jobLiveness,
  openDatabase,
  processExists,
} from "@learn-rig/store";
import { afterEach, beforeEach, expect, it } from "vitest";
import { fixture } from "./helpers/fixture.js";

const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const at = "2026-12-24T00:00:00.000Z";
const continuesAt = "2026-12-24T03:00:00.000Z";
let context: Awaited<ReturnType<typeof fixture>>;
beforeEach(async () => {
  context = await fixture();
});
afterEach(() => context.close());

/** What the server does with job logs each time it starts, on a fresh connection. */
async function startServer() {
  const { home, clock } = context;
  const { jobs: jobsDir, locks: locksDir } = home.layout;
  const db = openDatabase(home);
  try {
    await importJobLogs(db, {
      jobsDir,
      clock,
      live: () => jobLiveness({ locksDir, hostname: hostname(), isAlive: processExists }),
    });
    return createBuildRepository(db, clock).getBuild(id);
  } finally {
    db.close();
  }
}

it("keeps a waiting build from the terminal over a restart, until its lock is gone", async () => {
  const { layout } = context.home;
  const uuid = context.cache.resolve("aws-mini").uuid;
  const lock = join(layout.locks, `build-${uuid}.lock`);
  await writeFile(
    lock,
    JSON.stringify({
      jobId: id,
      op: "build",
      pid: process.pid,
      hostname: hostname(),
      startedAt: at,
    }),
  );
  const events = [
    {
      type: "job_start",
      op: "build",
      opVersion: "1.0.0",
      origin: "cli",
      rig: { uuid, id: "aws-mini", path: "paper" },
      args: { approve: false, pauseAfterPart: false },
      concurrency: 1,
    },
    {
      type: "build_state",
      state: "waiting",
      reason: "usage_limit",
      message: "Waiting.",
      continuesAt,
    },
  ];
  await writeFile(
    join(layout.jobs, `${id}.jsonl`),
    events
      .map((data, seq) => `${JSON.stringify({ v: 1, jobId: id, seq, at, ...data })}\n`)
      .join(""),
  );
  for (const _start of [1, 2]) {
    expect(await startServer()).toMatchObject({
      rigId: "aws-mini",
      jobStatus: "running",
      state: "waiting",
      continuesAt: new Date(continuesAt),
    });
  }
  await rm(lock);
  expect(await startServer()).toMatchObject({
    jobStatus: "interrupted",
    state: "stopped",
    reason: "interrupted",
    continuesAt: null,
  });
});
