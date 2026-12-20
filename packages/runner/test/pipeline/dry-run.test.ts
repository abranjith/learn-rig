// @module-tag git
import { existsSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createClaudeCodeAdapter } from "../../src/adapters/claude-code/adapter.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  snapshot,
  testEnv,
  testPoolOp,
  testWriteOp,
  workspaceAgent,
} from "../helpers/test-ops.js";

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

describe("dryRunJob", () => {
  it("describes each task without writing anything", async () => {
    const adapter = workspaceAgent(() => []);
    const files = await snapshot(temp.rigDir);
    const head = await temp.git("rev-parse", "HEAD");
    const result = await dryRunJob(
      testPoolOp,
      temp.rigDir,
      { nodes: ["exhale-underwater", "side-breathing"] },
      { maxBudgetUsd: 0.5 },
      testEnv(temp, dirs, { adapter }),
    );
    expect(result).toMatchObject({ exitCode: 0, problems: [], op: "test-pool", mode: "agent" });
    expect(result.agent).toEqual({ available: true, adapter: "scripted", version: "0.0.0" });
    expect(result.settings).toEqual({ concurrency: 2, budgetUsd: 0.5 });
    expect(result.tasks.map((task) => task.id)).toEqual([
      "pool-exhale-underwater",
      "pool-side-breathing",
    ]);
    expect(result.tasks[0]?.mayWrite).toContain("nodes/exhale-underwater/**");
    expect(result.tasks[0]?.invocation?.cwd).toBe(result.tasks[0]?.stagingPath);
    expect(result.gates).toContain("citations against the sources recorded in the task");
    expect(adapter.calls).toHaveLength(0);
    expect(await snapshot(temp.rigDir)).toEqual(files);
    expect(await temp.git("rev-parse", "HEAD")).toBe(head);
    expect(readdirSync(dirs.jobsDir)).toEqual([]);
    expect(readdirSync(dirs.locksDir)).toEqual([]);
    expect(readdirSync(dirs.tmpDir)).toEqual([]);
  });

  it("redacts MCP secrets in the agent invocation", async () => {
    const rig = await makeTempRig("aws-mini");
    try {
      const registry = {
        "aws-docs": {
          type: "mcp" as const,
          server: {
            transport: "stdio" as const,
            id: "aws-docs",
            command: "aws-docs-server",
            args: [],
            env: { API_TOKEN: "super-secret-value" },
          },
          readTools: [],
          addedAt: "2026-12-12T00:00:00.000Z",
        },
      };
      const result = await dryRunJob(
        testPoolOp,
        rig.rigDir,
        { nodes: ["vpc-basics"] },
        {},
        testEnv(rig, dirs, { adapter: createClaudeCodeAdapter(), registry }),
      );
      const text = JSON.stringify(result);
      expect(text).not.toContain("super-secret-value");
      expect(text).toContain("<redacted>");
      expect(result.tasks[0]?.invocation?.argv.length).toBeGreaterThan(0);
    } finally {
      await rig.cleanup();
    }
  });

  it("reports every problem and exit 3 for a source missing from the registry", async () => {
    const result = await dryRunJob(
      testPoolOp,
      temp.rigDir,
      { nodes: ["exhale-underwater"] },
      {},
      testEnv(temp, dirs, { adapter: workspaceAgent(() => []), registry: {} }),
    );
    expect(result.exitCode).toBe(3);
    expect(result.problems.join("\n")).toContain("rig sources add coaching-notes");
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0]?.invocation).toBeUndefined();
  });

  it("says when the agent is unavailable and uses a placeholder", async () => {
    const { AgentPreflightError } = await import("../../src/agent/adapter.js");
    const adapter = workspaceAgent(() => [], {
      preflightError: new AgentPreflightError("agent_missing", "the agent is not installed"),
    });
    const result = await dryRunJob(
      testPoolOp,
      temp.rigDir,
      { nodes: ["exhale-underwater"] },
      {},
      testEnv(temp, dirs, { adapter }),
    );
    expect(result.exitCode).toBe(3);
    expect(result.agent).toMatchObject({ available: false, version: "unknown" });
    expect(result.tasks[0]?.invocation).toBeDefined();
  });

  it("exit 2 for bad args or an invalid job id", async () => {
    const bad = await dryRunJob(
      testPoolOp,
      temp.rigDir,
      { nodes: [] },
      {},
      testEnv(temp, dirs, { adapter: workspaceAgent(() => []) }),
    );
    expect(bad.exitCode).toBe(2);
    expect(bad.tasks).toEqual([]);
    const id = await dryRunJob(
      testWriteOp,
      temp.rigDir,
      { writes: {} },
      { jobId: "x" },
      testEnv(temp, dirs),
    );
    expect(id.exitCode).toBe(2);
  });

  it("describes a deterministic op without an agent", async () => {
    const result = await dryRunJob(
      testWriteOp,
      temp.rigDir,
      { writes: {} },
      {},
      testEnv(temp, dirs),
    );
    expect(result).toMatchObject({ exitCode: 0, mode: "deterministic" });
    expect(result.agent).toBeUndefined();
    expect(result.tasks).toMatchObject([
      { id: "write", mayWrite: ["rig.yaml", "curriculum.yaml", "proposals/*.md"] },
    ]);
    expect(existsSync(dirs.jobsDir)).toBe(true);
  });
});
