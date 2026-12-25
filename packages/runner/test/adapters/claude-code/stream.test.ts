import { describe, expect, it } from "vitest";
import { createClaudeStreamParser, toToolRef } from "../../../src/adapters/claude-code/stream.js";
import { collectEvents } from "../../../src/agent/run.js";
import type { AgentEvent } from "../../../src/agent/types.js";
import {
  assistant,
  expectation,
  init,
  rateLimit,
  result,
  STRUCTURED_SUCCESS,
  toolResult,
  toolUse,
  WS,
} from "./lines.js";

const OK_EXIT = { code: 0, signal: null, stderrTail: "" };

function parse(
  lines: string[],
  exp = expectation(),
  exit: { code: number | null; signal: string | null; stderrTail: string } = OK_EXIT,
) {
  const parser = createClaudeStreamParser(exp, { now: () => 1000 });
  const events: AgentEvent[] = [];
  for (const line of lines) {
    events.push(...parser.push(line));
  }
  events.push(...parser.end(exit));
  return { events, parser, types: events.map((event) => event.type) };
}

const FILES = expectation({
  tools: new Set(["Read", "Glob", "Grep", "Write", "Edit"]),
  outputRequested: false,
});

function errorOf(events: AgentEvent[]) {
  return events.find((event) => event.type === "error") as Extract<AgentEvent, { type: "error" }>;
}

describe("Claude Code stream parser", () => {
  it("maps a structured-output success, hiding the StructuredOutput tool", async () => {
    const { events, types } = parse(STRUCTURED_SUCCESS);
    expect(types).toEqual([
      "agent_specific",
      "agent_specific",
      "structured_output",
      "usage",
      "done",
    ]);
    expect(events[0]).toMatchObject({ kind: "init", adapter: "claude-code" });
    expect(events[0]?.type === "agent_specific" && events[0].data).not.toHaveProperty(
      "capabilities",
    );
    expect(events[0]?.type === "agent_specific" && events[0].data).not.toHaveProperty(
      "startup_timing",
    );
    expect(events[1]).toMatchObject({ kind: "rate_limit" });
    expect(events[2]).toMatchObject({ value: { answer: "ok" } });
    expect(events[3]).toEqual({
      type: "usage",
      seq: 3,
      inputTokens: 2,
      outputTokens: 53,
      cacheReadTokens: 1069,
      cacheWriteTokens: 2538,
      costUsd: 0.0005,
    });
    expect(events[4]).toEqual({
      type: "done",
      seq: 4,
      ok: true,
      durationMs: 867,
      numTurns: 2,
      denials: [],
    });
    await expect(collectEvents(events)).resolves.toMatchObject({ ok: true });
  });

  it("says which model the agent really uses, once its checks have passed", () => {
    const { events } = parse([init({ model: "claude-haiku" }), ...STRUCTURED_SUCCESS.slice(1)]);
    expect(events.filter((event) => event.type === "started")).toEqual([
      { type: "started", seq: 1, model: "claude-haiku" },
    ]);
  });

  it.each([
    ["no model", {}],
    ["an odd model", { model: 7 }],
    ["an empty model", { model: "" }],
    ["a failed check", { model: "claude-haiku", permissionMode: "default" }],
    ["another version", { model: "claude-haiku", claude_code_version: "2.1.400" }],
  ])("names no model with %s", (_name, overrides) => {
    const { types } = parse([init(overrides), ...STRUCTURED_SUCCESS.slice(1)]);
    expect(types[0]).toBe("agent_specific");
    expect(types).not.toContain("started");
  });

  it("maps a Write denied in dontAsk mode", async () => {
    const write = { file_path: `${WS}/out.txt`, content: "ok" };
    const { events, types } = parse(
      [
        init({ tools: ["Read", "Write"] }),
        toolUse("t1", "Write", write),
        toolResult("t1", "Permission to use Write has been denied", {
          isError: true,
          decision: "reject",
        }),
        assistant([
          { type: "thinking", thinking: "", signature: "x" },
          { type: "text", text: "stopped" },
        ]),
        result({
          structured_output: undefined,
          permission_denials: [{ tool_name: "Write", tool_use_id: "t1", tool_input: write }],
        }),
      ],
      FILES,
    );
    expect(types).toEqual(["agent_specific", "tool_call", "tool_result", "text", "usage", "done"]);
    expect(events[1]).toMatchObject({
      id: "t1",
      tool: { kind: "file_write", path: `${WS}/out.txt` },
    });
    expect(events[2]).toMatchObject({ id: "t1", isError: true, denied: true });
    const done = events.at(-1);
    expect(done?.type === "done" && done.denials).toEqual([
      { toolCallId: "t1", tool: { kind: "file_write", path: `${WS}/out.txt` } },
    ]);
    expect(done?.type === "done" && done.ok).toBe(true);
    await expect(collectEvents(events)).resolves.toBeDefined();
  });

  it("settles denials from the result when tool_result_meta is absent", () => {
    const { events } = parse(
      [
        init({ tools: ["Read"] }),
        toolUse("t1", "Read", { file_path: "/x" }),
        toolResult("t1", "denied", { isError: true }),
        result({
          structured_output: undefined,
          permission_denials: [
            { tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/x" } },
          ],
        }),
      ],
      FILES,
    );
    expect(events[2]).toMatchObject({ denied: false });
    expect(events.at(-1)).toMatchObject({
      denials: [{ toolCallId: "t1", tool: { kind: "file_read", path: "/x" } }],
    });
  });

  it("maps MCP tool calls with hyphenated ids", () => {
    const exp = expectation({
      mcpServerIds: new Set(["docs-source"]),
      outputRequested: false,
      tools: new Set(),
    });
    const { events } = parse(
      [
        init({
          tools: ["mcp__docs-source__read_page"],
          mcp_servers: [{ name: "docs-source", status: "connected" }],
        }),
        toolUse("m1", "mcp__docs-source__read_page", { url: "x" }),
        toolResult("m1", [{ type: "text", text: "page" }, { type: "image" }], {
          decision: "accept",
        }),
        result({ structured_output: undefined }),
      ],
      exp,
    );
    expect(events[1]).toMatchObject({
      tool: { kind: "mcp", server: "docs-source", tool: "read_page" },
    });
    expect(events[2]).toMatchObject({ content: "page\n[image]", denied: false, isError: false });
    expect(events.at(-1)).toMatchObject({ ok: true });
  });

  it("truncates long tool results", () => {
    const { events } = parse(
      [
        init({ tools: ["Read"] }),
        toolUse("t", "Read", {}),
        toolResult("t", "y".repeat(70_000)),
        result({ structured_output: undefined }),
      ],
      FILES,
    );
    const toolResultEvent = events[2];
    expect(toolResultEvent?.type === "tool_result" && toolResultEvent.content.length).toBe(
      64 * 1024,
    );
    expect(toolResultEvent).toMatchObject({ truncated: true });
  });

  describe("startup isolation check", () => {
    it.each<[string, Record<string, unknown>, RegExp]>([
      ["an extra tool Bash", { tools: ["StructuredOutput", "Bash"] }, /tool Bash/],
      [
        "an MCP server canary",
        { mcp_servers: [{ name: "canary", status: "connected" }] },
        /MCP server canary/,
      ],
      [
        "a canary MCP tool",
        { tools: ["StructuredOutput", "mcp__canary__x"] },
        /tool mcp__canary__x/,
      ],
      ["a skill", { skills: ["canary-skill"] }, /skills \["canary-skill"\]/],
      ["a slash command", { slash_commands: ["canary"] }, /slash commands/],
      ["a non-builtin plugin", { plugins: [{ name: "x", source: "x@market" }] }, /plugin x@market/],
      ["a plugin without a source", { plugins: [{ name: "x" }] }, /plugin x/],
      [
        "an extra folder",
        { additional_directories: [WS, "/home/user/.scratch"] },
        /folder \/home\/user\/.scratch/,
      ],
      ["permission mode default", { permissionMode: "default" }, /permission mode default/],
    ])("refuses %s", async (_name, overrides, message) => {
      const { events, parser, types } = parse([init(overrides), ...STRUCTURED_SUCCESS.slice(1)]);
      expect(types).toEqual(["agent_specific", "error", "done"]);
      expect(errorOf(events)).toMatchObject({ code: "isolation_violation", retryable: false });
      expect(errorOf(events).message).toMatch(message);
      expect(parser.stopped).toBe(true);
      await expect(collectEvents(events)).resolves.toMatchObject({ ok: false });
    });

    it("reports a version change since preflight as agent_unsupported", async () => {
      const { events, parser } = parse([
        init({ claude_code_version: "2.1.400" }),
        ...STRUCTURED_SUCCESS.slice(1),
      ]);
      expect(events.map((event) => event.type)).toEqual(["agent_specific", "error", "done"]);
      expect(errorOf(events)).toMatchObject({ code: "agent_unsupported", retryable: false });
      expect(errorOf(events).message).toMatch(/changed from 2\.1\.327 to 2\.1\.400/);
      expect(parser.stopped).toBe(true);
      await expect(collectEvents(events)).resolves.toMatchObject({ ok: false });
    });

    it("refuses StructuredOutput when no output was requested", () => {
      const { events } = parse([init()], expectation({ tools: new Set(), outputRequested: false }));
      expect(errorOf(events).message).toMatch(/tool StructuredOutput/);
    });

    it("accepts Windows folders written with forward slashes and other case", () => {
      const exp = expectation({ platform: "win32", folders: ["C:\\Stage\\Job", "D:\\notes"] });
      const { events } = parse(
        [
          init({ additional_directories: ["c:/stage/job", "D:/notes/"] }),
          ...STRUCTURED_SUCCESS.slice(1),
        ],
        exp,
      );
      expect(events.at(-1)).toMatchObject({ ok: true });
    });

    it("compares POSIX folders case-sensitively", () => {
      const { events } = parse([init({ additional_directories: ["/Stage"] })]);
      expect(errorOf(events)?.code).toBe("isolation_violation");
    });

    it("accepts a missing additional_directories field", () => {
      const { events } = parse([
        init({ additional_directories: undefined }),
        ...STRUCTURED_SUCCESS.slice(1),
      ]);
      expect(events.at(-1)).toMatchObject({ ok: true });
    });
  });

  describe("the page tool of an open-web run", () => {
    const TOOL = "mcp__learn-rig-web__read_page";
    const OPEN = expectation({
      tools: new Set(["WebSearch"]),
      pageTool: true,
      outputRequested: false,
    });
    const started = (overrides: Record<string, unknown> = {}) =>
      init({
        tools: ["WebSearch", TOOL],
        mcp_servers: [{ name: "learn-rig-web", status: "connected" }],
        ...overrides,
      });

    it("is a web read, and an error result doesn't end the run", () => {
      const url = "https://docs.example.com/guide";
      const { events } = parse(
        [
          started(),
          toolUse("p1", TOOL, { url: "https://printer.local/" }),
          toolResult("p1", "This page can't be read", { isError: true }),
          toolUse("p2", TOOL, { url }),
          toolResult("p2", [{ type: "text", text: "the page" }], { decision: "accept" }),
          result({
            structured_output: undefined,
            permission_denials: [{ tool_name: TOOL, tool_use_id: "p3", tool_input: { url } }],
          }),
        ],
        OPEN,
      );
      expect(events[1]).toMatchObject({
        tool: { kind: "web_fetch", url: "https://printer.local/" },
      });
      expect(events[2]).toMatchObject({ isError: true, denied: false });
      expect(events[3]).toMatchObject({ tool: { kind: "web_fetch", url } });
      expect(events[4]).toMatchObject({ isError: false, content: "the page" });
      expect(events.at(-1)).toMatchObject({
        ok: true,
        denials: [{ toolCallId: "p3", tool: { kind: "web_fetch", url } }],
      });
    });

    it.each<[string, Record<string, unknown>]>([
      ["the agent's own web tool", { tools: ["WebSearch", "WebFetch", TOOL] }],
      ["a second page-tool tool", { tools: [TOOL, "mcp__learn-rig-web__other"] }],
      [
        "another MCP server",
        {
          mcp_servers: [
            { name: "learn-rig-web", status: "connected" },
            { name: "notes", status: "connected" },
          ],
        },
      ],
    ])("%s is an isolation violation", (_name, overrides) => {
      const { events, parser } = parse([started(overrides)], OPEN);
      expect(errorOf(events)).toMatchObject({ code: "isolation_violation", retryable: false });
      expect(parser.stopped).toBe(true);
    });

    it.each<[string, Record<string, unknown>]>([
      ["missing", { mcp_servers: [], tools: ["WebSearch"] }],
      ["failed", { mcp_servers: [{ name: "learn-rig-web", status: "failed" }], tools: [] }],
      ["without a status", { mcp_servers: [{ name: "learn-rig-web" }] }],
      ["connected without its tool", { tools: ["WebSearch"] }],
    ])("a page tool that is %s stops the run, and it is retried", (_name, overrides) => {
      const { events, parser } = parse([started(overrides)], OPEN);
      expect(errorOf(events)).toMatchObject({ code: "agent_failed", retryable: true });
      expect(errorOf(events).message).toContain("page tool");
      expect(parser.stopped).toBe(true);
    });

    it("may still be starting", () => {
      const { events } = parse(
        [
          started({
            mcp_servers: [{ name: "learn-rig-web", status: "pending" }],
            tools: ["WebSearch"],
          }),
          result({ structured_output: undefined }),
        ],
        OPEN,
      );
      expect(events.at(-1)).toMatchObject({ ok: true });
    });

    it("is a violation in any other run, and a user's own server keeps its meaning", () => {
      const closed = expectation({ tools: new Set(["WebSearch"]), outputRequested: false });
      expect(errorOf(parse([started()], closed).events).code).toBe("isolation_violation");
      expect(toToolRef(TOOL, { url: "x" })).toEqual({
        kind: "mcp",
        server: "learn-rig-web",
        tool: "read_page",
      });
    });
  });

  describe("rate limits", () => {
    it("passes allowed and allowed_warning through", () => {
      const { events } = parse([
        init(),
        rateLimit("allowed_warning"),
        ...STRUCTURED_SUCCESS.slice(1),
      ]);
      expect(events[1]).toMatchObject({ type: "agent_specific", kind: "rate_limit" });
      expect(events.at(-1)).toMatchObject({ ok: true });
    });

    it("turns a rejection into usage_limited with resetsAt as ISO", async () => {
      const { events } = parse([
        init(),
        rateLimit("rejected", 1797069000),
        rateLimit("rejected", 1797069000),
        result({
          is_error: true,
          subtype: "success",
          api_error_status: 429,
          structured_output: undefined,
        }),
      ]);
      const errors = events.filter((event) => event.type === "error");
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        code: "usage_limited",
        retryable: true,
        resetsAt: "2026-12-12T09:50:00.000Z",
      });
      await expect(collectEvents(events)).resolves.toMatchObject({ ok: false });
    });
  });

  describe("error results", () => {
    it.each<[string, Record<string, unknown>, string, boolean]>([
      ["budget", { subtype: "error_max_budget_usd", is_error: true }, "budget_exceeded", false],
      ["max turns", { subtype: "error_max_turns", is_error: true }, "max_turns", false],
      [
        "structured output retries",
        { subtype: "error_max_structured_output_retries", is_error: true },
        "structured_output_missing",
        true,
      ],
      [
        "a 401",
        { is_error: true, api_error_status: 401, result: "Unauthorized" },
        "auth_required",
        false,
      ],
      [
        "a 403",
        { is_error: true, api_error_status: 403, result: "Forbidden" },
        "auth_required",
        false,
      ],
      [
        "a login message",
        { is_error: true, result: "Invalid API key · Please run /login" },
        "auth_required",
        false,
      ],
      [
        "a 429",
        { is_error: true, api_error_status: 429, result: "rate limited" },
        "usage_limited",
        true,
      ],
      [
        "a 500",
        { is_error: true, api_error_status: 500, result: "Overloaded" },
        "agent_failed",
        true,
      ],
      [
        "an unknown subtype",
        { subtype: "error_during_execution", is_error: true },
        "agent_failed",
        true,
      ],
    ])("classifies %s", async (_name, overrides, code, retryable) => {
      const { events } = parse([init(), result({ structured_output: undefined, ...overrides })]);
      expect(errorOf(events)).toMatchObject({ code, retryable });
      expect(events.at(-1)).toMatchObject({ type: "done", ok: false });
      await expect(collectEvents(events)).resolves.toMatchObject({ ok: false });
    });

    it("reports missing structured output", () => {
      const { events } = parse([init(), result({ structured_output: undefined })]);
      expect(errorOf(events)).toMatchObject({ code: "structured_output_missing", retryable: true });
    });

    it("does not require structured output when none was requested", () => {
      const { events } = parse(
        [init({ tools: [] }), result({ structured_output: undefined })],
        expectation({ tools: new Set(), outputRequested: false }),
      );
      expect(events.at(-1)).toMatchObject({ ok: true });
    });
  });

  describe("unknown and malformed output", () => {
    it("passes an unknown event type through", () => {
      const { events } = parse([
        init(),
        JSON.stringify({ type: "prompt_suggestion", text: "x" }),
        ...STRUCTURED_SUCCESS.slice(1),
      ]);
      expect(events[1]).toMatchObject({ type: "agent_specific", kind: "prompt_suggestion" });
      expect(events.at(-1)).toMatchObject({ ok: true });
    });

    it("passes other system subtypes and unknown content blocks through", () => {
      const { events } = parse([
        init(),
        JSON.stringify({ type: "system", subtype: "status", status: "x" }),
        assistant([{ type: "server_tool_use", id: "s" }]),
        ...STRUCTURED_SUCCESS.slice(1),
      ]);
      expect(events[1]).toMatchObject({ kind: "system/status" });
      expect(events[2]).toMatchObject({ kind: "content/server_tool_use" });
    });

    it.each<[string, string[], RegExp]>([
      [
        "an assistant event without message",
        [init(), '{"type":"assistant"}'],
        /line 2: assistant event with a wrong shape/,
      ],
      ["a non-JSON line", [init(), "not json"], /line 2: not JSON/],
      ["a JSON array", ["[1]"], /not a JSON object/],
      ["an event without type", ['{"a":1}'], /no event type/],
      [
        "an init with a wrong shape",
        ['{"type":"system","subtype":"init"}'],
        /init event with a wrong shape/,
      ],
      ["a second init", [init(), init()], /a second init/],
      ["a result before init", [result()], /result event before the init event/],
      [
        "a result with a wrong shape",
        [init(), '{"type":"result","subtype":1}'],
        /result event with a wrong shape/,
      ],
      [
        "a bad rate limit event",
        ['{"type":"rate_limit_event"}'],
        /rate_limit_event with a wrong shape/,
      ],
    ])("fails on %s", async (_name, lines, message) => {
      const { events, parser } = parse([...lines, ...STRUCTURED_SUCCESS.slice(1)]);
      expect(errorOf(events)).toMatchObject({ code: "protocol", retryable: false });
      expect(errorOf(events).message).toMatch(message);
      expect(parser.stopped).toBe(true);
      expect(events.at(-1)).toMatchObject({ type: "done", ok: false });
      expect(events.filter((event) => event.type === "done")).toHaveLength(1);
      await expect(collectEvents(events)).resolves.toBeDefined();
    });

    it("ignores blank lines", () => {
      const { events } = parse(["", ...STRUCTURED_SUCCESS, "  "]);
      expect(events.at(-1)).toMatchObject({ ok: true });
    });
  });

  describe("end of stream", () => {
    it("classifies a login message on stderr after exit 1", () => {
      const { events } = parse([], expectation(), {
        code: 1,
        signal: null,
        stderrTail: "Invalid API key · Please run /login",
      });
      expect(events.map((event) => event.type)).toEqual(["error", "done"]);
      expect(errorOf(events)).toMatchObject({
        code: "auth_required",
        detail: "Invalid API key · Please run /login",
      });
    });

    it("reports a non-zero exit without a result as agent_failed with the stderr tail", () => {
      const stderr = `${"x".repeat(5000)}tail`;
      const { events } = parse([init()], expectation(), {
        code: 1,
        signal: null,
        stderrTail: stderr,
      });
      const error = errorOf(events);
      expect(error).toMatchObject({ code: "agent_failed", retryable: true });
      expect(error.message).toMatch(/exited with code 1 without a result/);
      expect(error.detail).toHaveLength(4096);
      expect(error.detail?.endsWith("tail")).toBe(true);
    });

    it("reports a clean exit without a result and a signal", () => {
      expect(errorOf(parse([init()]).events).message).toMatch(/exited without a result/);
      expect(
        errorOf(
          parse([init()], expectation(), { code: null, signal: "SIGKILL", stderrTail: "" }).events,
        ).message,
      ).toMatch(/ended by SIGKILL/);
    });

    it("uses the clock when the result gave no duration", () => {
      const { events } = parse([]);
      expect(events.at(-1)).toMatchObject({ durationMs: 0 });
    });

    it("emits done exactly once and nothing after it", () => {
      const parser = createClaudeStreamParser(expectation());
      parser.push(init());
      const first = parser.end(OK_EXIT);
      expect(first.filter((event) => event.type === "done")).toHaveLength(1);
      expect(parser.end(OK_EXIT)).toEqual([]);
      expect(parser.push(result())).toEqual([]);
      expect(
        parser.fail({ type: "error", code: "aborted", message: "x", retryable: false }),
      ).toEqual([]);
      expect(parser.note("cleanup_failed", {})).toEqual([]);
    });

    it("fail() stops the stream and end() adds only done", () => {
      const parser = createClaudeStreamParser(expectation());
      const events = [
        ...parser.push(init()),
        ...parser.fail({ type: "error", code: "aborted", message: "aborted", retryable: false }),
        ...parser.push(result()),
        ...parser.note("cleanup_failed", { message: "x" }),
        ...parser.end({ code: null, signal: "SIGTERM", stderrTail: "" }),
      ];
      expect(events.map((event) => event.type)).toEqual([
        "agent_specific",
        "error",
        "agent_specific",
        "done",
      ]);
      expect(events.map((event) => event.seq)).toEqual([0, 1, 2, 3]);
    });
  });
});

describe("toToolRef", () => {
  it.each<[string, unknown, unknown]>([
    ["Read", { file_path: "/a" }, { kind: "file_read", path: "/a" }],
    ["Glob", { pattern: "*.md", path: "/d" }, { kind: "file_read", path: "/d" }],
    ["Grep", { pattern: "x" }, { kind: "file_read" }],
    ["Edit", { file_path: "/a" }, { kind: "file_write", path: "/a" }],
    ["Write", null, { kind: "file_write" }],
    [
      "WebFetch",
      { url: "https://e.example", prompt: "p" },
      { kind: "web_fetch", url: "https://e.example" },
    ],
    ["WebSearch", { query: "q" }, { kind: "web_search", query: "q" }],
    ["mcp__docs-source__read_page", {}, { kind: "mcp", server: "docs-source", tool: "read_page" }],
    ["mcp__Bad_Server__x", {}, { kind: "other", name: "mcp__Bad_Server__x" }],
    ["Bash", { command: "ls" }, { kind: "other", name: "Bash" }],
  ])("%s", (name, input, ref) => {
    expect(toToolRef(name, input)).toEqual(ref);
  });
});
