import { describe, expect, it } from "vitest";
import { AgentPreflightError } from "../../src/agent/adapter.js";
import { NO_TOOLS } from "../../src/agent/profile.js";
import { collectRun } from "../../src/agent/run.js";
import { createScriptedAdapter } from "../../src/agent/scripted.js";
import type { AgentEvent, AgentRunSpec } from "../../src/agent/types.js";

const SPEC: AgentRunSpec = {
  op: "quiz",
  opVersion: "1.0.0",
  prompt: "say ok",
  profile: NO_TOOLS("/stage"),
  maxBudgetUsd: 0.1,
};

describe("createScriptedAdapter", () => {
  it("replays events with seq and appends done", async () => {
    const adapter = createScriptedAdapter({
      platform: "posix",
      script: [
        { type: "text", text: "a" },
        { type: "structured_output", value: { ok: true } },
      ],
    });
    const run = await collectRun(adapter.run(SPEC));
    expect(run.events.map((event) => [event.seq, event.type])).toEqual([
      [0, "text"],
      [1, "structured_output"],
      [2, "done"],
    ]);
    expect(run.ok).toBe(true);
    expect(adapter.calls).toEqual([SPEC]);
  });

  it("appends done{ok:false} after a scripted error", async () => {
    const adapter = createScriptedAdapter({
      platform: "posix",
      script: [{ type: "error", code: "usage_limited", message: "limit", retryable: true }],
    });
    const run = await collectRun(adapter.run(SPEC));
    expect(run.ok).toBe(false);
    expect(run.error?.code).toBe("usage_limited");
  });

  it("stops at a scripted done", async () => {
    const adapter = createScriptedAdapter({
      platform: "posix",
      script: [
        { type: "done", ok: true, durationMs: 5, denials: [] },
        { type: "text", text: "ignored" },
      ],
    });
    const run = await collectRun(adapter.run(SPEC));
    expect(run.events).toHaveLength(1);
    expect(run.done.durationMs).toBe(5);
  });

  it("accepts a script function of the spec", async () => {
    const adapter = createScriptedAdapter({
      platform: "posix",
      script: (spec) => [{ type: "text", text: spec.op }],
    });
    const run = await collectRun(adapter.run(SPEC));
    expect(run.events[0]).toMatchObject({ type: "text", text: "quiz" });
  });

  it("stops with aborted when the signal fires mid-script", async () => {
    const controller = new AbortController();
    const adapter = createScriptedAdapter({
      platform: "posix",
      script: [
        { type: "text", text: "1" },
        { type: "text", text: "2" },
        { type: "text", text: "3" },
      ],
    });
    const events: AgentEvent[] = [];
    for await (const event of adapter.run(SPEC, controller.signal)) {
      events.push(event);
      if (event.type === "text") {
        controller.abort();
      }
    }
    expect(events.map((event) => event.type)).toEqual(["text", "error", "done"]);
    expect(events[1]).toMatchObject({ code: "aborted" });
    expect(events[2]).toMatchObject({ ok: false });
  });

  it("refuses an invalid spec without recording it", async () => {
    const adapter = createScriptedAdapter({ platform: "posix", script: [] });
    const run = await collectRun(adapter.run({ ...SPEC, maxBudgetUsd: 0 }));
    expect(run.error?.code).toBe("invalid_spec");
    expect(run.ok).toBe(false);
    expect(adapter.calls).toEqual([]);
  });

  it("returns or throws from preflight", async () => {
    const ok = createScriptedAdapter({ id: "fake", script: [] });
    await expect(ok.preflight()).resolves.toEqual({
      adapter: "fake",
      version: "0.0.0",
      executable: "fake",
    });
    const failing = createScriptedAdapter({
      script: [],
      preflightError: new AgentPreflightError("agent_missing", "nope"),
    });
    await expect(failing.preflight()).rejects.toMatchObject({ code: "agent_missing" });
  });

  it("describes a run without secrets or the prompt", () => {
    const adapter = createScriptedAdapter({ script: [] });
    const description = adapter.describe(SPEC, {
      adapter: "scripted",
      version: "1",
      executable: "x",
    });
    expect(description.stdin).toBe("<stdin: 6 bytes>");
    expect(JSON.stringify(description)).not.toContain("say ok");
  });
});
