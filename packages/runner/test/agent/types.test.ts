import { describe, expect, it } from "vitest";
import { AGENT_ERROR_POLICY, AgentPreflightError } from "../../src/agent/adapter.js";
import { NO_TOOLS } from "../../src/agent/profile.js";
import {
  AGENT_ERROR_CODES,
  type AgentEvent,
  agentEventSchema,
  agentRunSpecSchema,
  agentToolRefSchema,
  MAX_ERROR_DETAIL_CHARS,
  MAX_INSTRUCTIONS_BYTES,
  MAX_PROMPT_BYTES,
  MAX_TOOL_RESULT_CHARS,
} from "../../src/agent/types.js";

const EVENTS: AgentEvent[] = [
  { type: "text", seq: 0, text: "hello" },
  {
    type: "tool_call",
    seq: 1,
    id: "t1",
    tool: { kind: "file_read", path: "a.md" },
    input: { a: 1 },
  },
  {
    type: "tool_result",
    seq: 2,
    id: "t1",
    isError: false,
    denied: false,
    content: "x",
    truncated: true,
  },
  { type: "structured_output", seq: 3, value: { ok: true } },
  {
    type: "usage",
    seq: 4,
    inputTokens: 1,
    outputTokens: 2,
    cacheReadTokens: 3,
    cacheWriteTokens: 4,
    costUsd: 0.01,
  },
  {
    type: "error",
    seq: 5,
    code: "usage_limited",
    message: "limit",
    retryable: true,
    resetsAt: "2026-12-11T10:00:00.000Z",
    detail: "tail",
  },
  { type: "started", seq: 0, model: "claude-opus-5-6" },
  { type: "agent_specific", seq: 6, adapter: "x", kind: "init", data: { a: [1] } },
  {
    type: "done",
    seq: 7,
    ok: false,
    durationMs: 12,
    numTurns: 2,
    denials: [{ toolCallId: "t1", tool: { kind: "mcp", server: "docs-source", tool: "read" } }],
  },
];

const SPEC = {
  op: "author",
  opVersion: "1.2.3",
  prompt: "write the word ok to out.txt",
  profile: NO_TOOLS("/stage"),
  maxBudgetUsd: 0.1,
};

describe("agentEventSchema", () => {
  it.each(EVENTS.map((event) => [event.type, event] as const))("round-trips %s", (_type, event) => {
    expect(agentEventSchema.parse(event)).toEqual(event);
  });

  it("refuses unknown event types and extra keys", () => {
    expect(agentEventSchema.safeParse({ type: "thinking", seq: 0, text: "x" }).success).toBe(false);
    expect(agentEventSchema.safeParse({ type: "text", seq: 0, text: "x", raw: 1 }).success).toBe(
      false,
    );
  });

  it("refuses negative or fractional seq", () => {
    expect(agentEventSchema.safeParse({ type: "text", seq: -1, text: "x" }).success).toBe(false);
    expect(agentEventSchema.safeParse({ type: "text", seq: 1.5, text: "x" }).success).toBe(false);
  });

  it("caps tool_result content and error detail", () => {
    const tooLong = "x".repeat(MAX_TOOL_RESULT_CHARS + 1);
    expect(agentEventSchema.safeParse({ ...EVENTS[2], content: tooLong }).success).toBe(false);
    expect(
      agentEventSchema.safeParse({ ...EVENTS[5], detail: "x".repeat(MAX_ERROR_DETAIL_CHARS + 1) })
        .success,
    ).toBe(false);
  });

  it("refuses an unknown error code and a non-ISO resetsAt", () => {
    expect(agentEventSchema.safeParse({ ...EVENTS[5], code: "oops" }).success).toBe(false);
    expect(agentEventSchema.safeParse({ ...EVENTS[5], resetsAt: "tomorrow" }).success).toBe(false);
  });
});

describe("agentToolRefSchema", () => {
  it("has only agent-neutral kinds", () => {
    const kinds = agentToolRefSchema.options.map((option) => option.shape.kind.value);
    expect(kinds).toEqual(["file_read", "file_write", "web_fetch", "web_search", "mcp", "other"]);
  });

  it("requires a content-id MCP server", () => {
    expect(agentToolRefSchema.safeParse({ kind: "mcp", server: "Bad_Id", tool: "x" }).success).toBe(
      false,
    );
  });
});

describe("agentRunSpecSchema", () => {
  it("accepts a valid spec", () => {
    expect(agentRunSpecSchema.safeParse(SPEC).success).toBe(true);
  });

  it.each([
    ["maxBudgetUsd missing", { ...SPEC, maxBudgetUsd: undefined }],
    ["maxBudgetUsd 0", { ...SPEC, maxBudgetUsd: 0 }],
    ["maxBudgetUsd negative", { ...SPEC, maxBudgetUsd: -1 }],
    ["maxBudgetUsd infinite", { ...SPEC, maxBudgetUsd: Number.POSITIVE_INFINITY }],
    ["an empty prompt", { ...SPEC, prompt: "" }],
    ["a 1 MiB + 1 byte prompt", { ...SPEC, prompt: "x".repeat(MAX_PROMPT_BYTES + 1) }],
    [
      "instructions over 256 KiB",
      { ...SPEC, instructions: "x".repeat(MAX_INSTRUCTIONS_BYTES + 1) },
    ],
    ["a non-semver opVersion", { ...SPEC, opVersion: "1.0" }],
    ["a bad op id", { ...SPEC, op: "Author" }],
    ["a model that looks like a flag", { ...SPEC, model: "--dangerously-skip-permissions" }],
    ["a model with a space", { ...SPEC, model: "a b" }],
    ["a fractional timeout", { ...SPEC, timeoutMs: 1.5 }],
    ["an unknown key", { ...SPEC, tools: ["x"] }],
    ["a non-object outputSchema", { ...SPEC, outputSchema: "x" }],
  ])("refuses %s", (_name, spec) => {
    expect(agentRunSpecSchema.safeParse(spec).success).toBe(false);
  });

  it("counts the prompt limit in UTF-8 bytes", () => {
    const multiByte = "é".repeat(MAX_PROMPT_BYTES / 2);
    expect(agentRunSpecSchema.safeParse({ ...SPEC, prompt: multiByte }).success).toBe(true);
    expect(agentRunSpecSchema.safeParse({ ...SPEC, prompt: `${multiByte}x` }).success).toBe(false);
  });

  it("accepts a 1 MiB prompt and typical model names", () => {
    expect(
      agentRunSpecSchema.safeParse({ ...SPEC, prompt: "x".repeat(MAX_PROMPT_BYTES) }).success,
    ).toBe(true);
    for (const model of ["haiku", "opus[1m]", "us.vendor.model-v1:0"]) {
      expect(agentRunSpecSchema.safeParse({ ...SPEC, model }).success).toBe(true);
    }
  });
});

describe("AGENT_ERROR_POLICY", () => {
  it("covers every error code", () => {
    expect(Object.keys(AGENT_ERROR_POLICY).sort()).toEqual([...AGENT_ERROR_CODES].sort());
  });

  it("marks environment problems as preconditions", () => {
    const preconditions = AGENT_ERROR_CODES.filter((code) => AGENT_ERROR_POLICY[code].precondition);
    expect(preconditions).toEqual([
      "agent_missing",
      "agent_unsupported",
      "auth_required",
      "argv_too_long",
    ]);
  });

  it("marks retryable codes as in the spec table", () => {
    const retryable = AGENT_ERROR_CODES.filter((code) => AGENT_ERROR_POLICY[code].retryable);
    expect(retryable).toEqual([
      "usage_limited",
      "structured_output_missing",
      "timeout",
      "agent_failed",
    ]);
  });
});

describe("AgentPreflightError", () => {
  it("carries a code and message", () => {
    const error = new AgentPreflightError("agent_missing", "not found");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("AgentPreflightError");
    expect(error.code).toBe("agent_missing");
    expect(error.message).toBe("not found");
  });
});
