import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createClaudeCodeAdapter } from "../../../src/adapters/claude-code/adapter.js";
import { AgentPreflightError } from "../../../src/agent/adapter.js";
import { createAgentAdapter, KNOWN_AGENT_ADAPTERS } from "../../../src/agent/registry.js";
import { createFakeEnv } from "./fake.js";

const envs: ReturnType<typeof createFakeEnv>[] = [];
function fake(config: Parameters<typeof createFakeEnv>[0] = {}) {
  const env = createFakeEnv(config);
  envs.push(env);
  return env;
}

afterEach(() => {
  for (const env of envs.splice(0)) {
    env.cleanup();
  }
});

describe("Claude Code preflight", () => {
  it("returns AgentInfo for a supported version", async () => {
    const env = fake();
    const info = await env.adapter().preflight();
    expect(info).toEqual({
      adapter: "claude-code",
      version: "2.1.327",
      executable: process.execPath,
    });
  });

  it("refuses an unsupported version", async () => {
    const env = fake({ version: "2.2.0" });
    const promise = env.adapter().preflight();
    await expect(promise).rejects.toBeInstanceOf(AgentPreflightError);
    await expect(promise).rejects.toMatchObject({ code: "agent_unsupported" });
    await expect(promise).rejects.toThrow(
      /2\.2\.0 is not supported; learn-rig supports >=2\.1\.327 <2\.2\.0/,
    );
    await expect(promise).rejects.toThrow(/pnpm test:live/);
  });

  it("refuses unreadable version output", async () => {
    const env = fake({ versionOutput: "something else\n" });
    await expect(env.adapter().preflight()).rejects.toMatchObject({
      code: "agent_unsupported",
      message: expect.stringContaining("something else"),
    });
  });

  it("refuses a version command that fails", async () => {
    const env = fake({ versionExitCode: 1 });
    await expect(env.adapter().preflight()).rejects.toMatchObject({ code: "agent_unsupported" });
  });

  it("reports a missing executable", async () => {
    const env = fake();
    const adapter = createClaudeCodeAdapter({
      executable: join(env.root, "no-such-claude"),
      env: { PATH: "" },
    });
    await expect(adapter.preflight()).rejects.toMatchObject({
      code: "agent_missing",
      message: "Claude Code was not found on PATH. Install it and log in, then retry.",
    });
    const bare = createClaudeCodeAdapter({
      executable: "no-such-claude-xyz",
      env: { PATH: env.root },
    });
    await expect(bare.preflight()).rejects.toMatchObject({ code: "agent_missing" });
  });

  it("caches the result and spawns only once", async () => {
    const env = fake();
    const adapter = env.adapter();
    const [a, b] = await Promise.all([adapter.preflight(), adapter.preflight()]);
    await adapter.preflight();
    expect(a).toBe(b);
    expect(env.reports()).toHaveLength(1);
  });

  it("does not cache a failure", async () => {
    const env = fake({ version: "2.2.0" });
    const adapter = env.adapter();
    await expect(adapter.preflight()).rejects.toBeInstanceOf(AgentPreflightError);
    env.setConfig({ version: "2.1.330" });
    await expect(adapter.preflight()).resolves.toMatchObject({ version: "2.1.330" });
  });

  it("runs --version with the scrubbed environment", async () => {
    const env = fake();
    await env
      .adapter({
        env: {
          ...process.env,
          CLAUDECODE: "1",
          CLAUDE_CODE_SESSION_ID: "x",
          ANTHROPIC_API_KEY: "k",
        },
      })
      .preflight();
    const [report] = env.reports();
    expect(report?.argv).toEqual(["--version"]);
    expect(report?.envKeys.filter((key) => /^(CLAUDE|ANTHROPIC)/i.test(key))).toEqual([]);
  });
});

describe("createAgentAdapter", () => {
  it("creates the Claude Code adapter", () => {
    expect(createAgentAdapter("claude-code").id).toBe("claude-code");
    expect(KNOWN_AGENT_ADAPTERS).toEqual(["claude-code"]);
  });

  it("refuses an unknown id and lists the known ones", () => {
    expect(() => createAgentAdapter("codex")).toThrow(AgentPreflightError);
    expect(() => createAgentAdapter("toString")).toThrow(/Known agents: claude-code/);
  });
});
