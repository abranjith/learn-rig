// @module-tag git
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseJobLog, type SourceRecord, sha256 } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { AgentPreflightError } from "../../src/agent/adapter.js";
import { type ProposedPracticeItem, reconcilePracticeItems } from "../../src/ids/reconcile.js";
import { jobLogPath } from "../../src/job/log.js";
import { acquireRigLock } from "../../src/locks/rig-lock.js";
import { PipelineError } from "../../src/pipeline/context.js";
import { runJob } from "../../src/pipeline/job.js";
import { buildSandboxProfile } from "../../src/profile/build-profile.js";
import { normalizeSourceText } from "../../src/sources/normalize.js";
import { LAYOUTS, makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  followUp,
  type JobDirs,
  makeJobDirs,
  NOTES_FILE,
  readEvents,
  snapshot,
  stagingLeft,
  testEnv,
  testPoolOp,
  testWriteOp,
  usageEvent,
  workspaceAgent,
} from "../helpers/test-ops.js";

const NODE = "exhale-underwater";
const PRACTICE = "practice.yaml";
const ARGS = { nodes: [NODE] };
const SWIM_UUID = "961bdf88-39d4-47ad-939b-e842f6cd7125";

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

const commitCount = async (t = temp) => Number((await t.git("rev-list", "--count", "HEAD")).trim());
const logOf = (jobId: string) =>
  parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, jobId), "utf8")).events;

/** A good attempt: reads the notes, adds an item, proposes the notes as source n2. */
const goodAttempt = (ws: Parameters<Parameters<typeof workspaceAgent>[0]>[0]) => {
  ws.write(PRACTICE, `${ws.read(PRACTICE)}${followUp("q-new", "Is a steady exhale good?")}`);
  ws.write(
    "sources.json",
    JSON.stringify([
      { id: "n2", via: { type: "local", source: "coaching-notes", path: NOTES_FILE } },
    ]),
  );
  return [...readEvents(join(dirs.notesDir, NOTES_FILE)), usageEvent(0.1)];
};

describe("runJob: a task from preflight to commit", { timeout: 60_000 }, () => {
  it("preserves a practice id claimed during collection", async () => {
    const path = `nodes/${NODE}/practice.yaml`;
    const op = {
      ...testPoolOp,
      async collect(
        ctx: Parameters<typeof testPoolOp.collect>[0],
        task: Parameters<typeof testPoolOp.collect>[1],
        staging: Parameters<typeof testPoolOp.collect>[2],
      ) {
        const previous = await ctx.readHead(path);
        const { items } = parse(previous ?? "items: []") as { items: ProposedPracticeItem[] };
        const proposed = (
          parse(`items:\n${followUp("q-collected", "Try another prediction?")}`) as {
            items: ProposedPracticeItem[];
          }
        ).items;
        const result = await reconcilePracticeItems(
          previous,
          [...items, ...proposed],
          { role: "follow_up", level: "L0" },
          staging.reservations,
          staging.taskId,
        );
        return { message: task.scope, writes: { [path]: result.text } };
      },
    } satisfies typeof testPoolOp;
    const result = await runJob(
      op,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter: workspaceAgent(() => []) }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    const text = await temp.git("show", `HEAD:${path}`);
    expect(text).toContain("id: q-collected\n");
    expect(text).not.toContain("id: q-collected-2");
  });

  it("commits once with every trailer, completes sources.yaml and logs in order", async () => {
    const adapter = workspaceAgent(goodAttempt);
    const before = await commitCount();
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );

    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect(result.tasks).toMatchObject([{ id: `pool-${NODE}`, status: "succeeded", attempts: 1 }]);
    expect(result.costUsd).toBeCloseTo(0.1);
    expect(await commitCount()).toBe(before + 1);

    const message = await temp.git("log", "-1", "--format=%B");
    expect(message).toContain(`rig test-pool: add follow-ups to ${NODE}`);
    for (const trailer of [
      "Rig-Op: test-pool",
      "Rig-Op-Version: 1.0.0",
      `Rig-Job: ${result.jobId}`,
      `Rig-Scope: node:${NODE}/practice`,
      "Rig-Agent: scripted",
      "Rig-Agent-Version: 0.0.0",
      "Rig-Model: agent-default",
    ]) {
      expect(message).toContain(trailer);
    }

    const sources = parse(
      readFileSync(join(temp.rigDir, "nodes", NODE, "sources.yaml"), "utf8"),
    ) as {
      records: SourceRecord[];
    };
    const n2 = sources.records.find((record) => record.id === "n2");
    expect(n2?.hash).toBe(
      await sha256(normalizeSourceText(readFileSync(join(dirs.notesDir, NOTES_FILE), "utf8"))),
    );
    expect(sources.records.map((record) => record.id)).toEqual(["n1", "n2"]);
    const practice = readFileSync(join(temp.rigDir, "nodes", NODE, "practice.yaml"), "utf8");
    expect(practice).toContain("id: q-new");

    const types = logOf(result.jobId).map((event) => event.type);
    expect(types[0]).toBe("job_start");
    expect(types.at(-1)).toBe("job_end");
    expect(logOf(result.jobId).filter((event) => event.type === "job_plan")).toMatchObject([
      { tasks: [{ taskId: `pool-${NODE}`, scope: `node:${NODE}/practice` }] },
    ]);
    const order = [
      "job_plan",
      "task_start",
      "agent_event",
      "usage",
      "source_recorded",
      "gate_result",
      "commit",
      "task_end",
    ];
    const positions = order.map((type) => types.indexOf(type as never));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect((await temp.git("status", "--porcelain")).trim()).toBe("");
    expect(await stagingLeft(dirs)).toEqual([]);
  });

  it("logs the model each attempt really used", async () => {
    const adapter = workspaceAgent((ws) => {
      const beat = ws.call === 0 ? "b9" : "b1";
      ws.write(PRACTICE, `${ws.read(PRACTICE)}${followUp("q-new", "Breathe out?", beat)}`);
      return [{ type: "started", model: `model-${ws.call}` }];
    });
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    const log = logOf(result.jobId);
    expect(log.filter((event) => event.type === "agent_started")).toMatchObject([
      { taskId: `pool-${NODE}`, attempt: 1, model: "model-0" },
      { taskId: `pool-${NODE}`, attempt: 2, model: "model-1" },
    ]);
    expect(JSON.stringify(log.filter((event) => event.type === "agent_event"))).not.toContain(
      "model-",
    );
  });

  it("retries after a gate failure with the diagnostics, then commits exactly once", async () => {
    const adapter = workspaceAgent((ws) => {
      const beat = ws.call === 0 ? "b9" : "b1";
      ws.write(PRACTICE, `${ws.read(PRACTICE)}${followUp("q-new", "Breathe out?", beat)}`);
      return [];
    });
    const before = await commitCount();
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(result.tasks[0]?.attempts).toBe(2);
    expect(adapter.calls).toHaveLength(2);
    expect(adapter.calls[0]?.prompt).not.toContain("Problems found");
    expect(adapter.calls[1]?.prompt).toContain("## Problems found in your previous attempt");
    expect(adapter.calls[1]?.prompt).toMatch(/b9/);
    expect(await commitCount()).toBe(before + 1);
    const types = logOf(result.jobId).map((event) => event.type);
    expect(types.filter((type) => type === "retry")).toHaveLength(1);
  });

  it("leaves the rig byte-identical when the retries run out, and removes staging", async () => {
    const adapter = workspaceAgent((ws) => {
      ws.write(PRACTICE, `${ws.read(PRACTICE)}${followUp("q-new", "Bad?", "b9")}`);
      return [];
    });
    const files = await snapshot(temp.rigDir);
    const before = await commitCount();
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "failed", exitCode: 1, commits: 0 });
    expect(result.tasks[0]).toMatchObject({
      status: "failed",
      attempts: 3,
      error: { code: "gates" },
    });
    expect(await snapshot(temp.rigDir)).toEqual(files);
    expect(await commitCount()).toBe(before);
    expect(await stagingLeft(dirs)).toEqual([]);
  });

  it("retries structured_output_missing", async () => {
    const adapter = workspaceAgent((ws) => {
      if (ws.call === 0) {
        return [
          {
            type: "error",
            code: "structured_output_missing",
            message: "no output",
            retryable: true,
          },
        ];
      }
      return goodAttempt(ws);
    });
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(adapter.calls[1]?.prompt).toContain("structured_output_missing");
  });

  it("fails budget_exceeded without a retry", async () => {
    const adapter = workspaceAgent(() => [
      { type: "error", code: "budget_exceeded", message: "over budget", retryable: false },
    ]);
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result.tasks[0]).toMatchObject({
      status: "failed",
      attempts: 1,
      error: { code: "budget_exceeded" },
    });
    expect(adapter.calls).toHaveLength(1);
  });

  it("shares the budget across attempts and stops when it is used up", async () => {
    const adapter = workspaceAgent((ws) => {
      ws.write(PRACTICE, `${ws.read(PRACTICE)}${followUp("q-new", "Bad?", "b9")}`);
      return [usageEvent(0.6)];
    });
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      { maxBudgetUsd: 1 },
      testEnv(temp, dirs, { adapter }),
    );
    // $1 − $0.60 leaves $0.40 for the second attempt; after it nothing is left for a third.
    expect(adapter.calls.map((spec) => spec.maxBudgetUsd)).toEqual([1, 0.4]);
    expect(result.tasks[0]).toMatchObject({
      status: "failed",
      attempts: 3,
      error: { code: "budget_exceeded" },
    });
  });

  it("a cited source the agent never read is source.unrecorded, then retried", async () => {
    const adapter = workspaceAgent((ws) => {
      const events = goodAttempt(ws);
      return ws.call === 0 ? events.filter((event) => event.type === "usage") : events;
    });
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(adapter.calls[1]?.prompt).toContain("source.unrecorded");
    const log = logOf(result.jobId);
    expect(log.some((event) => event.type === "source_unrecorded" && event.recordId === "n2")).toBe(
      true,
    );
  });

  it("writes outside the node fail validateWrites, are retried, then fail the task", async () => {
    const adapter = workspaceAgent((ws) => {
      ws.write(
        "extra.json",
        JSON.stringify({ "nodes/side-breathing/practice.yaml": "items: []\n" }),
      );
      return [];
    });
    const files = await snapshot(temp.rigDir);
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(adapter.calls).toHaveLength(3);
    expect(adapter.calls[1]?.prompt).toContain("write.outside-scope");
    expect(result.tasks[0]).toMatchObject({ status: "failed", attempts: 3 });
    expect(await snapshot(temp.rigDir)).toEqual(files);
  });

  it("refuses an agent that writes sources.yaml itself", async () => {
    const adapter = workspaceAgent((ws) => {
      ws.write("extra.json", JSON.stringify({ [`nodes/${NODE}/sources.yaml`]: "records: []\n" }));
      return [];
    });
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(adapter.calls[1]?.prompt).toContain("write.sources-file");
    expect(result.tasks[0]?.status).toBe("failed");
  });

  it("a task that changes nothing is skipped without a commit", async () => {
    const adapter = workspaceAgent(() => []);
    const before = await commitCount();
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 0 });
    expect(result.tasks[0]?.status).toBe("skipped");
    expect(await commitCount()).toBe(before);
  });

  it("a rejecting pre-commit hook leaves the rig unchanged and fails the task", async () => {
    const gitDir = (await temp.git("rev-parse", "--absolute-git-dir")).trim();
    mkdirSync(join(gitDir, "hooks"), { recursive: true });
    writeFileSync(join(gitDir, "hooks", "pre-commit"), "#!/bin/sh\necho no >&2\nexit 1\n", {
      mode: 0o755,
    });
    const adapter = workspaceAgent(goodAttempt);
    const files = await snapshot(temp.rigDir);
    const head = await temp.git("rev-parse", "HEAD");
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result.tasks[0]).toMatchObject({ status: "failed", error: { code: "commit" } });
    expect(await temp.git("rev-parse", "HEAD")).toBe(head);
    expect(await snapshot(temp.rigDir)).toEqual(files);
    expect((await temp.git("status", "--porcelain")).trim()).toBe("");
  });

  it("gives the agent exactly the profile buildSandboxProfile makes, with no code execution", async () => {
    const adapter = workspaceAgent(goodAttempt);
    const env = testEnv(temp, dirs, { adapter });
    await runJob(testPoolOp, temp.rigDir, ARGS, {}, env);
    const spec = adapter.calls[0];
    expect(spec).toBeDefined();
    const expected = buildSandboxProfile(
      testPoolOp.capabilities,
      { mcp: [], local: ["coaching-notes"], web: { domains: [], search: false } },
      env.registry,
      spec?.profile.workspace ?? "",
      env.platform,
    );
    expect("profile" in expected && expected.profile).toEqual(spec?.profile);
    expect(Object.keys(spec?.profile ?? {}).sort()).toEqual([
      "files",
      "localSources",
      "mcpServers",
      "web",
      "workspace",
    ]);
    expect(JSON.stringify(spec)).not.toMatch(/shell|bash|exec|notebook/i);
    expect(spec?.instructions).toContain("Add the follow-up items");
  });

  it("a deterministic op does not retry", async () => {
    const result = await runJob(
      testWriteOp,
      temp.rigDir,
      { writes: { [`nodes/${NODE}/practice.yaml`]: "items: [\n" } },
      {},
      testEnv(temp, dirs),
    );
    expect(result.tasks[0]).toMatchObject({
      status: "failed",
      attempts: 1,
      error: { code: "gates" },
    });
  });
});

describe("runJob: preflight", { timeout: 60_000 }, () => {
  const expectRefused = async (
    promise: Promise<unknown>,
    exitCode: number,
    message: RegExp,
  ): Promise<void> => {
    const error = await promise.then(
      () => undefined,
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(PipelineError);
    expect((error as PipelineError).exitCode).toBe(exitCode);
    expect((error as PipelineError).message).toMatch(message);
  };

  it("refuses a dirty rig (exit 3)", async () => {
    writeFileSync(join(temp.rigDir, "notes.txt"), "draft");
    const adapter = workspaceAgent(goodAttempt);
    await expectRefused(
      runJob(testPoolOp, temp.rigDir, ARGS, {}, testEnv(temp, dirs, { adapter })),
      3,
      /uncommitted|changes/,
    );
    expect(adapter.calls).toHaveLength(0);
  });

  it("refuses an unapproved curriculum (exit 3)", async () => {
    const path = join(temp.rigDir, "curriculum.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: approved", "status: proposed"));
    await temp.git("commit", "-qam", "propose");
    const adapter = workspaceAgent(goodAttempt);
    await expectRefused(
      runJob(testPoolOp, temp.rigDir, ARGS, {}, testEnv(temp, dirs, { adapter })),
      3,
      /not approved/,
    );
  });

  it("refuses a source missing from the registry (exit 3, naming rig sources add)", async () => {
    const adapter = workspaceAgent(goodAttempt);
    await expectRefused(
      runJob(testPoolOp, temp.rigDir, ARGS, {}, testEnv(temp, dirs, { adapter, registry: {} })),
      3,
      /rig sources add coaching-notes/,
    );
  });

  it("refuses a committed rig with errors (exit 2)", async () => {
    writeFileSync(join(temp.rigDir, "nodes", NODE, "practice.yaml"), "items: [\n");
    await temp.git("commit", "-qam", "break");
    const adapter = workspaceAgent(goodAttempt);
    await expectRefused(
      runJob(testPoolOp, temp.rigDir, ARGS, {}, testEnv(temp, dirs, { adapter })),
      2,
      /rig validate/,
    );
  });

  it("refuses an unsupported agent (exit 3)", async () => {
    const adapter = workspaceAgent(goodAttempt, {
      preflightError: new AgentPreflightError("agent_unsupported", "the agent is too old"),
    });
    await expectRefused(
      runJob(testPoolOp, temp.rigDir, ARGS, {}, testEnv(temp, dirs, { adapter })),
      3,
      /too old/,
    );
  });

  it("refuses bad args (exit 2) and reports every problem together", async () => {
    writeFileSync(join(temp.rigDir, "notes.txt"), "draft");
    const error = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: [] },
      {},
      testEnv(temp, dirs, { registry: {} }),
    ).catch((cause: unknown) => cause as PipelineError);
    expect(error).toBeInstanceOf(PipelineError);
    expect((error as PipelineError).exitCode).toBe(2);
    expect((error as PipelineError).problems.length).toBeGreaterThanOrEqual(3);
  });

  it("refuses an invalid job id (exit 2)", async () => {
    await expectRefused(
      runJob(testPoolOp, temp.rigDir, ARGS, { jobId: "nope" }, testEnv(temp, dirs)),
      2,
      /not a valid job id/,
    );
  });

  it("refuses a rig another job holds (exit 3, naming the job)", async () => {
    const held = await acquireRigLock(dirs.locksDir, SWIM_UUID, {
      jobId: "01JFAKEJOB00000000000000000",
      op: "test-pool",
      startedAt: new Date().toISOString(),
    });
    try {
      await expectRefused(
        runJob(
          testPoolOp,
          temp.rigDir,
          ARGS,
          {},
          testEnv(temp, dirs, { adapter: workspaceAgent(goodAttempt) }),
        ),
        3,
        /01JFAKEJOB00000000000000000/,
      );
    } finally {
      await held.release();
    }
  });

  it("releases the rig lock after a job", async () => {
    const adapter = workspaceAgent(goodAttempt);
    await runJob(testPoolOp, temp.rigDir, ARGS, {}, testEnv(temp, dirs, { adapter }));
    const again = await runJob(
      testPoolOp,
      temp.rigDir,
      ARGS,
      {},
      testEnv(temp, dirs, { adapter: workspaceAgent(() => []) }),
    );
    expect(again.status).toBe("succeeded");
  });
});

describe("runJob: rig locations", { timeout: 60_000 }, () => {
  it.each(LAYOUTS)("succeeds with the rig in a %s layout", async (layout) => {
    const rig = await makeTempRig("swimming-mini", { layout });
    try {
      const adapter = workspaceAgent(goodAttempt);
      const result = await runJob(
        testPoolOp,
        rig.rigDir,
        ARGS,
        {},
        testEnv(rig, dirs, { adapter }),
      );
      expect(result).toMatchObject({ status: "succeeded", commits: 1 });
      const paths = (await rig.git("show", "--name-only", "--format=", "HEAD")).trim().split("\n");
      const prefix =
        rig.repoRoot === rig.rigDir
          ? ""
          : `${rig.rigDir
              .slice(rig.repoRoot.length + 1)
              .split("\\")
              .join("/")}/`;
      expect(paths.sort()).toEqual([
        `${prefix}nodes/${NODE}/practice.yaml`,
        `${prefix}nodes/${NODE}/sources.yaml`,
      ]);
    } finally {
      await rig.cleanup();
    }
  });

  it("refuses a rig outside any repository (exit 3)", async () => {
    const rig = await makeTempRig("swimming-mini", { repo: false });
    try {
      const error = await runJob(
        testPoolOp,
        rig.rigDir,
        ARGS,
        {},
        testEnv(rig, dirs, { adapter: workspaceAgent(goodAttempt) }),
      ).catch((cause: unknown) => cause);
      expect((error as PipelineError).exitCode).toBe(3);
    } finally {
      await rig.cleanup();
    }
  });
});
