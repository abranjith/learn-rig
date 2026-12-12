import { describe, expect, it } from "vitest";
import { AgentProtocolError, collectEvents } from "../../src/agent/run.js";
import type { AgentEvent } from "../../src/agent/types.js";

const done = (seq: number, ok = true): AgentEvent => ({
  type: "done",
  seq,
  ok,
  durationMs: 1,
  denials: [],
});

const GOOD: AgentEvent[] = [
  { type: "text", seq: 0, text: "hi" },
  {
    type: "tool_call",
    seq: 1,
    id: "a",
    tool: { kind: "web_fetch", url: "https://x.example" },
    input: {},
  },
  { type: "tool_result", seq: 2, id: "a", isError: false, denied: false, content: "ok" },
  { type: "structured_output", seq: 3, value: { n: 1 } },
  {
    type: "usage",
    seq: 4,
    inputTokens: 1,
    outputTokens: 1,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  {
    type: "usage",
    seq: 5,
    inputTokens: 2,
    outputTokens: 2,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  done(6),
];

describe("collectRun", () => {
  it("accepts a good sequence and summarizes it", async () => {
    const run = await collectEvents(GOOD);
    expect(run.ok).toBe(true);
    expect(run.events).toHaveLength(7);
    expect(run.structuredOutput).toEqual({ value: { n: 1 } });
    expect(run.usage?.inputTokens).toBe(2);
    expect(run.error).toBeUndefined();
    expect(run.done.seq).toBe(6);
  });

  it("accepts a lone done and gaps in seq", async () => {
    await expect(collectEvents([done(0)])).resolves.toMatchObject({ ok: true });
    await expect(
      collectEvents([{ type: "text", seq: 0, text: "" }, done(5)]),
    ).resolves.toMatchObject({ ok: true });
  });

  it("reports the first error", async () => {
    const run = await collectEvents([
      { type: "error", seq: 0, code: "timeout", message: "a", retryable: true },
      { type: "error", seq: 1, code: "aborted", message: "b", retryable: false },
      done(2, false),
    ]);
    expect(run.ok).toBe(false);
    expect(run.error?.code).toBe("timeout");
  });

  it.each<[string, AgentEvent[], RegExp]>([
    ["an empty stream", [], /without a done/],
    ["a missing done", [{ type: "text", seq: 0, text: "x" }], /without a done/],
    ["two done events", [done(0), done(1)], /after done/],
    ["an event after done", [done(0), { type: "text", seq: 1, text: "x" }], /after done/],
    [
      "ok true after an error",
      [{ type: "error", seq: 0, code: "protocol", message: "x", retryable: false }, done(1, true)],
      /ok although an error/,
    ],
    [
      "a tool_result for an unknown id",
      [
        { type: "tool_result", seq: 0, id: "zz", isError: false, denied: false, content: "" },
        done(1),
      ],
      /unknown tool_call id `zz`/,
    ],
    [
      "a repeated tool_call id",
      [
        { type: "tool_call", seq: 0, id: "a", tool: { kind: "other", name: "x" }, input: null },
        { type: "tool_call", seq: 1, id: "a", tool: { kind: "other", name: "x" }, input: null },
        done(2),
      ],
      /repeated/,
    ],
    [
      "two structured outputs",
      [
        { type: "structured_output", seq: 0, value: 1 },
        { type: "structured_output", seq: 1, value: 2 },
        done(2),
      ],
      /more than one structured_output/,
    ],
    ["a repeated seq", [{ type: "text", seq: 0, text: "x" }, done(0)], /not greater than 0/],
    ["a decreasing seq", [{ type: "text", seq: 3, text: "x" }, done(1)], /not greater than 3/],
    [
      "an event with a wrong shape",
      [{ type: "text", seq: 0 } as unknown as AgentEvent, done(1)],
      /wrong shape/,
    ],
  ])("rejects %s", async (_name, events, message) => {
    const promise = collectEvents(events);
    await expect(promise).rejects.toBeInstanceOf(AgentProtocolError);
    await expect(promise).rejects.toThrow(message);
  });
});
