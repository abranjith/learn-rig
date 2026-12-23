// @module-tag git
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentAdapter } from "../../src/agent/adapter.js";
import type { AgentEvent } from "../../src/agent/types.js";
import { jobLogPath } from "../../src/job/log.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  followUp,
  type JobDirs,
  makeJobDirs,
  stagingLeft,
  testEnv,
  testPoolOp,
  type Workspace,
  workspaceAgent,
} from "../helpers/test-ops.js";

const NODES = ["breathing-overview", "exhale-underwater", "side-breathing", "breathing-boss"];

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("swimming-mini");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

/** The node a run works on, from its prompt. */
const nodeOf = (ws: Workspace) => NODES.find((node) => ws.spec.prompt.includes(node)) ?? "";

/** Adds an item, except on the boss node, which has no layer to test (that task is skipped). */
const addItem = (ws: Workspace) => {
  const node = nodeOf(ws);
  if (node !== "breathing-boss") {
    ws.write("practice.yaml", `${ws.read("practice.yaml")}${followUp(`q-${node}-new`, "New?")}`);
  }
  return [];
};

/** Wraps an adapter to record how many runs overlap. */
function overlapping(inner: AgentAdapter): AgentAdapter & { max: () => number } {
  let running = 0;
  let max = 0;
  return {
    ...inner,
    async *run(spec, signal): AsyncGenerator<AgentEvent> {
      running += 1;
      max = Math.max(max, running);
      try {
        // Hold each run until a second one starts (or 5 s pass), so overlap does not depend
        // on timing; a pool that allowed more would still show a higher maximum.
        const started = Date.now();
        while (running < 2 && Date.now() - started < 5_000) {
          await delay(10);
        }
        yield* inner.run(spec, signal);
      } finally {
        running -= 1;
      }
    },
    max: () => max,
  };
}

const logOf = (jobId: string) =>
  parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, jobId), "utf8")).events;

describe("runJob: concurrency and stopping", { timeout: 60_000 }, () => {
  it("runs at most `concurrency` agents at once; each commit holds only its own node", async () => {
    const adapter = overlapping(workspaceAgent(addItem));
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: NODES },
      { concurrency: 2 },
      testEnv(temp, dirs, { adapter }),
    );
    expect(adapter.max()).toBe(2);
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 3 });
    expect(result.tasks.find((task) => task.id === "pool-breathing-boss")?.status).toBe("skipped");
    for (const task of result.tasks.filter((t) => t.commit !== undefined)) {
      const node = task.id.replace(/^pool-/, "");
      const paths = (await temp.git("show", "--name-only", "--format=", task.commit ?? ""))
        .trim()
        .split("\n");
      expect(paths).toEqual([`nodes/${node}/practice.yaml`]);
    }
  });

  it("takes concurrency from the rig's ops settings, then the default", async () => {
    const adapter = overlapping(workspaceAgent(addItem));
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: NODES },
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(adapter.max()).toBe(2);
    expect(logOf(result.jobId)[0]).toMatchObject({
      type: "job_start",
      concurrency: 2,
      maxBudgetUsd: 1,
    });
  });

  it("an abort cancels running and queued tasks, keeps commits and releases everything", async () => {
    const controller = new AbortController();
    const adapter = workspaceAgent((ws) => {
      if (ws.call === 1) {
        controller.abort();
      }
      return addItem(ws);
    });
    const before = Number((await temp.git("rev-list", "--count", "HEAD")).trim());
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: NODES },
      { concurrency: 1 },
      testEnv(temp, dirs, { adapter, signal: controller.signal }),
    );
    expect(result).toMatchObject({ status: "cancelled", exitCode: 1, commits: 1 });
    expect(result.tasks.map((task) => task.status)).toEqual([
      "succeeded",
      "cancelled",
      "cancelled",
      "cancelled",
    ]);
    expect(Number((await temp.git("rev-list", "--count", "HEAD")).trim())).toBe(before + 1);
    expect(logOf(result.jobId).at(-1)).toMatchObject({
      type: "job_end",
      status: "cancelled",
      exitCode: 1,
    });
    expect(await stagingLeft(dirs)).toEqual([]);
    expect((await temp.git("status", "--porcelain")).trim()).toBe("");
    // The lock is free again.
    const again = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: ["breathing-boss"] },
      {},
      testEnv(temp, dirs, { adapter: workspaceAgent(() => []) }),
    );
    expect(again.status).toBe("succeeded");
  });

  it("usage_limited stops new tasks, exits 1 and gives the reset time", async () => {
    const adapter = workspaceAgent((ws) =>
      ws.call === 0
        ? [
            {
              type: "error",
              code: "usage_limited",
              message: "limit",
              retryable: true,
              resetsAt: "2026-12-12T18:00:00.000Z",
            },
          ]
        : addItem(ws),
    );
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: NODES },
      { concurrency: 1 },
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "failed", exitCode: 1, commits: 0 });
    expect(adapter.calls).toHaveLength(1);
    const events = parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8")).events;
    expect(events.at(-2)).toMatchObject({
      type: "job_stopped",
      code: "usage_limited",
      resetsAt: "2026-12-12T18:00:00.000Z",
    });
    expect(result.stop?.code).toBe("usage_limited");
    expect(result.stop?.message).toContain("2026-12-12T18:00:00.000Z");
    expect(result.stop?.message).toContain("run the same command again");
    expect(result.tasks.slice(1).every((task) => task.status === "cancelled")).toBe(true);
  });

  it("an auth_required error stops the job with exit 3", async () => {
    const adapter = workspaceAgent(() => [
      {
        type: "error",
        code: "auth_required",
        message: "log in to the agent first",
        retryable: false,
      },
    ]);
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: NODES },
      { concurrency: 1 },
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "failed", exitCode: 3 });
    expect(result.stop?.message).toContain("log in");
    expect(adapter.calls).toHaveLength(1);
  });

  it("isolation_violation stops the job with exit 1", async () => {
    const adapter = workspaceAgent(() => [
      {
        type: "error",
        code: "isolation_violation",
        message: "it read the user's settings",
        retryable: false,
      },
    ]);
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: NODES },
      { concurrency: 1 },
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "failed", exitCode: 1 });
    expect(result.stop?.message).toContain("sandbox profile");
  });

  it("feeds every job log event to onEvent", async () => {
    const seen: string[] = [];
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: ["exhale-underwater"] },
      { origin: "shell" },
      testEnv(temp, dirs, {
        adapter: workspaceAgent(addItem),
        onEvent: (event) => seen.push(event.type),
      }),
    );
    expect(seen).toEqual(logOf(result.jobId).map((event) => event.type));
    expect(logOf(result.jobId)[0]).toMatchObject({ type: "job_start", origin: "shell" });
  });
});

it.each([0, 3])(
  "ends at five consecutive failures with %i earlier failures",
  async (already) => {
    const nodes = Array.from({ length: 8 }, (_, i) => `topic-${i}`);
    const adapter = workspaceAgent(() => [
      { type: "error", code: "max_turns", message: "turn limit", retryable: false },
    ]);
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes },
      { concurrency: 1, stopAfterFailures: { limit: 5, already } },
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({
      failureStreak: 5,
      exitCode: 1,
      stop: { code: "repeated_failures" },
    });
    expect(adapter.calls).toHaveLength(5 - already);
    expect(result.tasks.slice(5 - already).every((t) => t.status === "cancelled")).toBe(true);
  },
  60000,
);

it("omits excluded topics from the plan and groups commits with the parent", async () => {
  const adapter = workspaceAgent(addItem);
  const parent = "01J00000000000000000000000";
  const result = await runJob(
    testPoolOp,
    temp.rigDir,
    { nodes: NODES },
    {
      exceptNodes: NODES.slice(1),
      parent,
      undoWithParent: true,
      stopAfterFailures: { limit: 5, already: 4 },
    },
    testEnv(temp, dirs, { adapter }),
  );
  expect(result).toMatchObject({ failureStreak: 0, commits: 1 });
  expect(await temp.git("log", "-1", "--format=%B")).toContain(`Rig-Parent: ${parent}`);
  const events = parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8")).events;
  expect(events.find((e) => e.type === "job_plan")).toMatchObject({
    tasks: [{ taskId: "pool-breathing-overview" }],
  });
  expect(events.some((e) => e.type === "job_stopped")).toBe(false);
}, 60000);

it.each([true, false])(
  "skips do not reset failures, success does, limit enabled %s",
  async (enabled) => {
    const nodes = [
      "bad-1",
      "bad-2",
      "bad-3",
      "bad-4",
      "breathing-boss",
      "exhale-underwater",
      "bad-5",
      "bad-6",
      "bad-7",
      "bad-8",
    ];
    const adapter = workspaceAgent((ws) =>
      nodeOf(ws)
        ? addItem(ws)
        : [{ type: "error", code: "max_turns", message: "turn limit", retryable: false }],
    );
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes },
      { concurrency: 1, ...(enabled ? { stopAfterFailures: { limit: 5, already: 0 } } : {}) },
      testEnv(temp, dirs, { adapter }),
    );
    expect(result.stop).toBeUndefined();
    expect(result.failureStreak).toBe(4);
    expect(result.commits).toBe(1);
    expect(result.tasks[4]?.status).toBe("skipped");
  },
  60000,
);
