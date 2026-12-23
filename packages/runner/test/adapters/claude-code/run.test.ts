import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClaudeCodeAdapter } from "../../../src/adapters/claude-code/adapter.js";
import { NO_TOOLS } from "../../../src/agent/profile.js";
import { collectRun } from "../../../src/agent/run.js";
import type { AgentEvent, AgentRunSpec } from "../../../src/agent/types.js";
import { createFakeEnv, type FakeConfig } from "./fake.js";
import { init, result, toolResult, toolUse } from "./lines.js";

const PROMPT = "write the word ok to out.txt";
const SCHEMA = { type: "object", properties: { answer: { type: "string" } } };

const envs: ReturnType<typeof createFakeEnv>[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const env of envs.splice(0)) {
    env.cleanup();
  }
});

function setup(config: FakeConfig = {}) {
  const env = createFakeEnv(config);
  envs.push(env);
  mkdirSync(env.workspace);
  const spec: AgentRunSpec = {
    op: "quiz",
    opVersion: "1.0.0",
    prompt: PROMPT,
    instructions: "placeholder skill text",
    profile: NO_TOOLS(env.workspace),
    outputSchema: SCHEMA,
    maxBudgetUsd: 0.1,
  };
  return { env, spec, pidFile: join(env.root, "pid"), childPidFile: join(env.root, "child-pid") };
}

/** A successful structured-output stream whose init matches a no-tools profile. */
const SUCCESS = [
  init({ additional_directories: [] }),
  toolUse("toolu_so", "StructuredOutput", { answer: "ok" }),
  toolResult("toolu_so", "Structured output provided successfully", { decision: "accept" }),
  result(),
];

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitGone(pid: number, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (!isAlive(pid)) {
      return true;
    }
    await delay(100);
  }
  return !isAlive(pid);
}

async function waitFor(path: string, ms = 10_000): Promise<string> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (existsSync(path)) {
      const text = readFileSync(path, "utf8");
      if (text !== "") {
        return text;
      }
    }
    await delay(25);
  }
  throw new Error(`timed out waiting for ${path}`);
}

function runDirOf(argv: readonly string[]): string {
  return dirname(argv[argv.indexOf("--mcp-config") + 1] ?? "");
}

describe("Claude Code run()", () => {
  it("runs a structured-output success with the prompt on stdin only", async () => {
    const { env, spec } = setup({ lines: SUCCESS });
    const adapter = env.adapter({
      env: {
        ...process.env,
        CLAUDECODE: "1",
        CLAUDE_CODE_SESSION_ID: "parent",
        ANTHROPIC_API_KEY: "k",
      },
    });
    const run = await collectRun(adapter.run(spec));
    expect(run.events.map((event) => event.type)).toEqual([
      "agent_specific",
      "structured_output",
      "usage",
      "done",
    ]);
    expect(run.ok).toBe(true);
    expect(run.structuredOutput).toEqual({ value: { answer: "ok" } });

    const report = env.reports().at(-1);
    expect(report?.stdin).toBe(PROMPT);
    expect(report?.argv.join(" ")).not.toContain(PROMPT);
    expect(report?.argv.join(" ")).not.toContain("placeholder skill text");
    expect(report?.cwd.toLowerCase()).toBe(env.workspace.toLowerCase());
    const runDir = runDirOf(report?.argv ?? []);
    expect(runDir.toLowerCase().startsWith(env.workspace.toLowerCase())).toBe(false);
    expect(JSON.parse(report?.mcpConfig ?? "")).toEqual({ mcpServers: {} });
    expect(report?.instructions).toBe("placeholder skill text");
    expect(report?.envKeys.filter((key) => /^(CLAUDE|ANTHROPIC)/i.test(key))).toEqual([]);
    expect(existsSync(runDir)).toBe(false);
  });

  it("removes the run folder after a failure", async () => {
    const { env, spec } = setup({ exitCode: 1, stderr: "boom" });
    const run = await collectRun(env.adapter().run(spec));
    expect(run.error).toMatchObject({ code: "agent_failed", detail: "boom", retryable: true });
    expect(existsSync(runDirOf(env.reports().at(-1)?.argv ?? []))).toBe(false);
  });

  it("aborts, killing the agent and its children, and removes the run folder", async () => {
    const { env, spec, pidFile, childPidFile } = setup();
    env.setConfig({
      lines: [init({ additional_directories: [] })],
      hang: true,
      pidFile,
      childPidFile,
    });
    const controller = new AbortController();
    const events: AgentEvent[] = [];
    for await (const event of env.adapter().run(spec, controller.signal)) {
      events.push(event);
      if (events.length === 1) {
        await waitFor(childPidFile);
        controller.abort();
      }
    }
    expect(events.map((event) => event.type)).toEqual(["agent_specific", "error", "done"]);
    expect(events[1]).toMatchObject({ code: "aborted", retryable: false });
    expect(events[2]).toMatchObject({ ok: false });
    const pid = Number(readFileSync(pidFile, "utf8"));
    const childPid = Number(readFileSync(childPidFile, "utf8"));
    expect(await waitGone(pid, 6000)).toBe(true);
    expect(await waitGone(childPid, 6000)).toBe(true);
    expect(existsSync(runDirOf(env.reports().at(-1)?.argv ?? []))).toBe(false);
  }, 20_000);

  it("refuses to start when the signal is already aborted", async () => {
    const { env, spec } = setup({ lines: SUCCESS });
    const controller = new AbortController();
    controller.abort();
    const run = await collectRun(env.adapter().run(spec, controller.signal));
    expect(run.error?.code).toBe("aborted");
    expect(env.reports().filter((report) => !report.argv.includes("--version"))).toEqual([]);
  });

  it("times out", async () => {
    const { env, spec } = setup({ hang: true });
    const started = Date.now();
    const run = await collectRun(env.adapter().run({ ...spec, timeoutMs: 200 }));
    expect(run.error).toMatchObject({ code: "timeout", retryable: true });
    expect(run.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 20_000);

  it("kills the agent when the consumer stops early", async () => {
    const { env, spec, pidFile } = setup();
    env.setConfig({ lines: [init({ additional_directories: [] })], hang: true, pidFile });
    const iterator = env.adapter().run(spec)[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value).toMatchObject({ type: "agent_specific" });
    await waitFor(pidFile);
    await iterator.return?.();
    const pid = Number(readFileSync(pidFile, "utf8"));
    expect(await waitGone(pid, 6000)).toBe(true);
    expect(existsSync(runDirOf(env.reports().at(-1)?.argv ?? []))).toBe(false);
  }, 20_000);

  it("kills the agent on an isolation violation before it prints the rest", async () => {
    const { env, spec, pidFile } = setup();
    env.setConfig({
      lines: [
        init({ tools: ["StructuredOutput", "Bash"], additional_directories: [] }),
        ...SUCCESS.slice(1),
      ],
      delayMs: 300,
      hang: true,
      pidFile,
    });
    const run = await collectRun(env.adapter().run(spec));
    expect(run.events.map((event) => event.type)).toEqual(["agent_specific", "error", "done"]);
    expect(run.error).toMatchObject({ code: "isolation_violation" });
    expect(run.error?.message).toMatch(/tool Bash/);
    expect(await waitGone(Number(readFileSync(pidFile, "utf8")), 6000)).toBe(true);
  }, 20_000);

  it("fails with protocol on a non-JSON line and kills the agent", async () => {
    const { env, spec } = setup({
      lines: [init({ additional_directories: [] }), "garbage"],
      hang: true,
    });
    const run = await collectRun(env.adapter().run(spec));
    expect(run.error).toMatchObject({ code: "protocol" });
  }, 20_000);

  it("reads CRLF lines and a last line without a newline", async () => {
    const { env, spec } = setup();
    const lastNoNewline = SUCCESS.slice(0, -1).map((line) => `${line}\r`);
    env.setConfig({ lines: [...lastNoNewline, SUCCESS.at(-1) ?? ""] });
    const run = await collectRun(env.adapter().run(spec));
    expect(run.ok).toBe(true);
  });

  it("reports a missing executable", async () => {
    const { spec } = setup();
    const adapter = createClaudeCodeAdapter({
      executable: "no-such-claude-xyz",
      env: { PATH: tmpdir() },
    });
    const run = await collectRun(adapter.run(spec));
    expect(run.error).toMatchObject({ code: "agent_missing", retryable: false });
    expect(run.events).toHaveLength(2);
  });

  it("reports an unsupported version without spawning a run", async () => {
    const { env, spec } = setup({ version: "2.2.0" });
    const run = await collectRun(env.adapter().run(spec));
    expect(run.error?.code).toBe("agent_unsupported");
    expect(env.reports().map((report) => report.argv)).toEqual([["--version"]]);
  });

  it("refuses an invalid spec and spawns nothing", async () => {
    const { env, spec } = setup();
    const run = await collectRun(env.adapter().run({ ...spec, maxBudgetUsd: 0 }));
    expect(run.error).toMatchObject({ code: "invalid_spec" });
    expect(run.error?.message).toMatch(/maxBudgetUsd/);
    expect(env.reports()).toEqual([]);
  });

  it("refuses a workspace that does not exist", async () => {
    const { env, spec } = setup();
    const run = await collectRun(
      env.adapter().run({ ...spec, profile: NO_TOOLS(join(env.root, "missing")) }),
    );
    expect(run.error).toMatchObject({
      code: "invalid_spec",
      message: "the workspace folder does not exist",
    });
    expect(env.reports()).toEqual([]);
  });

  it("describes a run without creating files or showing secrets", async () => {
    const { env, spec } = setup();
    // Only this worker may create run folders under this test?s private root.
    for (const key of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(key, env.root);
    expect(tmpdir()).toBe(env.root);
    const before = readdirSync(tmpdir()).filter((name) => name.startsWith("learn-rig-run-")).length;
    const adapter = env.adapter();
    const info = await adapter.preflight();
    const description = adapter.describe(
      {
        ...spec,
        profile: {
          ...spec.profile,
          mcpServers: [
            {
              transport: "stdio",
              id: "docs",
              command: "docs-mcp",
              args: [],
              env: { TOKEN: "s3cret" },
            },
          ],
        },
      },
      info,
    );
    expect(JSON.stringify(description)).not.toContain("s3cret");
    expect(JSON.stringify(description)).not.toContain(PROMPT);
    expect(description.cwd).toBe(env.workspace);
    expect(readdirSync(tmpdir()).filter((name) => name.startsWith("learn-rig-run-")).length).toBe(
      before,
    );
    expect(() => adapter.describe({ ...spec, maxBudgetUsd: -1 }, info)).toThrow(/invalid run spec/);
  });
});
