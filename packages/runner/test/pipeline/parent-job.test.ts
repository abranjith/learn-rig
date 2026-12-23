// @module-tag git
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { type JobLogEvent, parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { jobLogPath } from "../../src/job/log.js";
import { createLogger } from "../../src/job/logger.js";
import { newLogArgs } from "../../src/ops/new.js";
import { locateRevertRig } from "../../src/ops/revert.js";
import type { RunnerEnv } from "../../src/pipeline/context.js";
import { runJob } from "../../src/pipeline/job.js";
import { parentLockPath, runParentJob } from "../../src/pipeline/parent-job.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  createAgent,
  followUp,
  type JobDirs,
  makeJobDirs,
  testCreateOp,
  testEnv,
  testPoolOp,
  usageEvent,
  workspaceAgent,
} from "../helpers/test-ops.js";

const PARENT = "01K0000000000000000000000A";
const NODES = ["exhale-underwater", "side-breathing"] as const;
const SECRETS = ["Tying knots at sea", "Sail alone", "Nothing yet", "Two hours", "A shoelace"];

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

/** Adds one item to the node of the task, for 10 cents. */
const adding = () =>
  workspaceAgent((ws) => {
    const node = NODES.find((name) => ws.spec.prompt.includes(name));
    ws.write("practice.yaml", `${ws.read("practice.yaml")}${followUp(`q-${node}`, "New?")}`);
    return [usageEvent(0.1)];
  });

const eventsOf = (jobId: string): JobLogEvent[] => {
  const parsed = parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, jobId), "utf8"));
  expect(parsed.invalidLines).toEqual([]);
  return [...parsed.events];
};
const startOf = (jobId: string) => eventsOf(jobId)[0];
const endOf = (jobId: string) => eventsOf(jobId).at(-1);
const input = (more = {}) => ({
  op: "new",
  opVersion: "1.2.0",
  rigDir: temp.rigDir,
  logArgs: { id: "swimming-mini" },
  jobId: PARENT,
  ...more,
});
const envWith = (more: Partial<RunnerEnv> = {}) =>
  testEnv(temp, dirs, { adapter: adding(), ...more });

describe("runParentJob", { timeout: 60_000 }, () => {
  it("names itself in both children and ends with their cost and the course's uuid", async () => {
    const seen: string[] = [];
    const env = envWith({ onEvent: (event) => seen.push(`${event.jobId} ${event.type}`) });
    const result = await runParentJob(input({ origin: "shell" }), env, async (child, parent) => {
      expect(parent.jobId).toBe(PARENT);
      for (const node of NODES) {
        // The parent holds no rig lock; its own lock stays, also between two children.
        const locks = readdirSync(dirs.locksDir);
        expect(locks).toEqual([`job-${PARENT}.lock`]);
        await child(testPoolOp, { nodes: [node] });
      }
      return { status: "succeeded", value: "done" };
    });

    expect(result).toMatchObject({ jobId: PARENT, status: "succeeded", value: "done" });
    expect(result.jobs.map(({ commits }) => commits)).toEqual([1, 1]);
    expect(result.costUsd).toBeCloseTo(0.2);
    const uuid = result.jobs[0]?.rig.uuid;
    expect(startOf(PARENT)).toMatchObject({
      op: "new",
      origin: "shell",
      rig: { uuid, id: "swimming-mini", path: temp.rigDir },
      args: { id: "swimming-mini" },
    });
    expect(startOf(PARENT)).not.toHaveProperty("parent");
    expect(endOf(PARENT)).toMatchObject({ type: "job_end", status: "succeeded", commits: 0 });
    expect((endOf(PARENT) as { costUsd: number }).costUsd).toBeCloseTo(0.2);
    expect(endOf(PARENT)).toMatchObject({ rigUuid: uuid });
    for (const { jobId } of result.jobs) {
      expect(jobId).not.toBe(PARENT);
      expect(startOf(jobId)).toMatchObject({ parent: PARENT, origin: "shell" });
    }
    expect(seen[0]).toBe(`${PARENT} job_start`);
    expect(seen.at(-1)).toBe(`${PARENT} job_end`);
    expect(existsSync(parentLockPath(dirs.locksDir, PARENT))).toBe(false);
  });

  it("learns the uuid of a course that a child creates", async () => {
    const uuid = "0b3f8e4c-5d6a-4b7c-8d9e-0f1a2b3c4d5e";
    await temp.cleanup();
    temp = await makeTempRig("swimming-mini", { commit: false });
    for (const name of readdirSync(temp.rigDir).filter((entry) => entry !== ".git")) {
      await rm(join(temp.rigDir, name), { recursive: true });
    }
    const env = envWith({ adapter: createAgent("tiny", uuid) });
    await runParentJob(input(), env, async (child) => {
      const made = await child(testCreateOp, { id: "tiny", uuid });
      return { status: made.status, value: undefined };
    });
    expect((startOf(PARENT) as { rig: object }).rig).not.toHaveProperty("uuid");
    expect(endOf(PARENT)).toMatchObject({ status: "succeeded", rigUuid: uuid });
  });

  it("lets its caller go on after a child fails", async () => {
    let call = 0;
    const adapter = workspaceAgent((ws) => {
      call += 1;
      if (call <= 3) ws.write("practice.yaml", "items: [\n");
      else ws.write("practice.yaml", `${ws.read("practice.yaml")}${followUp("q-ok", "New?")}`);
      return [];
    });
    const result = await runParentJob(input(), envWith({ adapter }), async (child) => {
      const statuses = [];
      for (const node of NODES) statuses.push((await child(testPoolOp, { nodes: [node] })).status);
      return { status: "failed", value: statuses };
    });
    expect(result).toMatchObject({ status: "failed", value: ["failed", "succeeded"] });
    expect(endOf(PARENT)).toMatchObject({ status: "failed", exitCode: 1 });
  });

  it("an exception still ends the log and releases the lock", async () => {
    const run = runParentJob(input(), envWith(), async () => {
      throw new Error("broken");
    });
    await expect(run).rejects.toThrow("broken");
    expect(endOf(PARENT)).toMatchObject({ type: "job_end", status: "failed", exitCode: 1 });
    expect(readdirSync(dirs.locksDir)).toEqual([]);
  });

  it("a child that can't start passes its exit code on", async () => {
    const run = runParentJob(input(), envWith(), async (child) => {
      await child(testPoolOp, { nodes: [] });
      return { status: "succeeded", value: undefined };
    });
    await expect(run).rejects.toMatchObject({ name: "PipelineError", exitCode: 2 });
    expect(endOf(PARENT)).toMatchObject({ status: "failed", exitCode: 2 });
  });

  it("a stop during the first child cancels both, and the second never starts", async () => {
    const controller = new AbortController();
    const adapter = workspaceAgent(() => {
      controller.abort();
      return [usageEvent(0.1)];
    });
    let reached = false;
    const result = await runParentJob(
      input(),
      envWith({ adapter, signal: controller.signal }),
      async (child) => {
        await child(testPoolOp, { nodes: [NODES[0]] });
        await child(testPoolOp, { nodes: [NODES[1]] });
        reached = true;
        return { status: "succeeded", value: "never" };
      },
    );
    expect(reached).toBe(false);
    expect(result.status).toBe("cancelled");
    expect(result).not.toHaveProperty("value");
    expect(result.jobs.map(({ status }) => status)).toEqual(["cancelled"]);
    expect(endOf(PARENT)).toMatchObject({ status: "cancelled" });
    expect(readdirSync(dirs.jobsDir)).toHaveLength(2);
    expect(readdirSync(dirs.locksDir)).toEqual([]);
  });

  it("refuses a bad id, and an id that is running", async () => {
    const never = async () => ({ status: "succeeded" as const, value: undefined });
    await expect(runParentJob(input({ jobId: "x" }), envWith(), never)).rejects.toMatchObject({
      exitCode: 2,
    });
    await runParentJob(input(), envWith(), async () => {
      await expect(runParentJob(input(), envWith(), never)).rejects.toMatchObject({ exitCode: 3 });
      return never();
    });
  });
});

describe("what the log keeps of the arguments", { timeout: 60_000 }, () => {
  it("leaves out everything the learner said about themselves", () => {
    const [topic = "", goal = "", prior = "", time = "", familiar = ""] = SECRETS;
    const kept = newLogArgs({
      id: "knots",
      research: true,
      avoid: [],
      topic,
      goal,
      prior,
      time,
      compare: { familiar },
      license: "CC-BY-4.0",
      sources: { local: [], mcp: [], web: { domains: [], search: false } },
      dir: "/knots",
    });
    expect(Object.keys(kept).sort()).toEqual([
      "avoid",
      "dir",
      "id",
      "license",
      "research",
      "sources",
    ]);
  });

  it("the start event has `logArgs`, and no info line has the rest", async () => {
    let lines = "";
    const logger = createLogger({
      level: "info",
      destination: {
        write: (line: string) => {
          lines += line;
        },
      },
    });
    const op = { ...testPoolOp, logArgs: () => ({ kept: true }) };
    const result = await runJob(op, temp.rigDir, { nodes: [NODES[0]] }, {}, envWith({ logger }));
    expect(startOf(result.jobId)).toMatchObject({ args: { kept: true } });
    expect(JSON.stringify(startOf(result.jobId))).not.toContain(NODES[0]);
    expect(lines).not.toContain(NODES[0]);
  });
});

describe("reverting a parent", { timeout: 60_000 }, () => {
  it("lists the children with commits, newest first, and changes nothing", async () => {
    let call = 0;
    const adapter = workspaceAgent((ws) => {
      call += 1;
      // The second child changes nothing, so there is nothing to undo in it.
      if (call !== 2) {
        ws.write("practice.yaml", `${ws.read("practice.yaml")}${followUp(`q-${call}`, "New?")}`);
      }
      return [];
    });
    const { jobs } = await runParentJob(input(), envWith({ adapter }), async (child) => {
      for (const node of [...NODES, NODES[0]]) await child(testPoolOp, { nodes: [node] });
      return { status: "succeeded", value: undefined };
    });
    const head = await temp.git("rev-parse", "HEAD");
    const refused = await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: PARENT }).catch(
      (cause) => cause,
    );
    expect(refused).toMatchObject({ exitCode: 2 });
    expect(refused.message.split("\n").slice(1)).toEqual([
      `  rig revert ${jobs[2]?.jobId}   (test-pool)`,
      `  rig revert ${jobs[0]?.jobId}   (test-pool)`,
    ]);
    expect(await temp.git("rev-parse", "HEAD")).toBe(head);
    // A child is undone like any job.
    const child = jobs[2]?.jobId ?? "";
    expect(await locateRevertRig({ jobsDir: dirs.jobsDir, jobId: child })).toBe(temp.rigDir);
  });

  it("says so when no child made a commit", async () => {
    const adapter = workspaceAgent(() => []);
    await runParentJob(input(), envWith({ adapter }), async (child) => {
      await child(testPoolOp, { nodes: [NODES[0]] });
      return { status: "succeeded", value: undefined };
    });
    await expect(locateRevertRig({ jobsDir: dirs.jobsDir, jobId: PARENT })).rejects.toThrow(
      "nothing to undo",
    );
  });
});
