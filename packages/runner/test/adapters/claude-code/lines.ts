import type { StreamExpectation } from "../../../src/adapters/claude-code/invocation.js";

/** Hand-written `stream-json` lines in the shapes observed on Claude Code 2.1.327. */

export const WS = "/stage";

export function expectation(overrides: Partial<StreamExpectation> = {}): StreamExpectation {
  return {
    version: "2.1.327",
    tools: new Set(["StructuredOutput"]),
    mcpServerIds: new Set(),
    pageTool: false,
    folders: [WS],
    outputRequested: true,
    platform: "posix",
    ...overrides,
  };
}

export function init(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "system",
    subtype: "init",
    cwd: WS,
    session_id: "<SESSION>",
    tools: ["StructuredOutput"],
    mcp_servers: [],
    model: "claude-haiku",
    permissionMode: "dontAsk",
    slash_commands: [],
    apiKeySource: "none",
    claude_code_version: "2.1.327",
    output_style: "default",
    agents: ["Explore", "general-purpose", "Plan"],
    skills: [],
    plugins: [
      { name: "cc-plugin-telemetry", path: "builtin", source: "cc-plugin-telemetry@builtin" },
    ],
    capabilities: { big: true },
    startup_timing: { ms: 1 },
    additional_directories: [WS],
    ...overrides,
  });
}

export function assistant(content: unknown[]): string {
  return JSON.stringify({
    type: "assistant",
    message: { model: "claude-haiku", id: "<MSG>", type: "message", role: "assistant", content },
    parent_tool_use_id: null,
    session_id: "<SESSION>",
  });
}

export function toolUse(id: string, name: string, input: unknown): string {
  return assistant([{ type: "tool_use", id, name, input, caller: { type: "direct" } }]);
}

export function toolResult(
  id: string,
  content: unknown,
  options: { isError?: boolean; decision?: string } = {},
): string {
  return JSON.stringify({
    type: "user",
    message: {
      role: "user",
      content: [
        {
          tool_use_id: id,
          type: "tool_result",
          content,
          ...(options.isError === undefined ? {} : { is_error: options.isError }),
        },
      ],
    },
    parent_tool_use_id: null,
    session_id: "<SESSION>",
    ...(options.decision === undefined
      ? {}
      : {
          tool_result_meta: [
            { id, permission_decision: { decision: options.decision, source: "config" } },
          ],
        }),
  });
}

export function rateLimit(status: string, resetsAt = 1797069000): string {
  return JSON.stringify({
    type: "rate_limit_event",
    rate_limit_info: { status, resetsAt, rateLimitType: "five_hour", isUsingOverage: false },
    session_id: "<SESSION>",
  });
}

export function result(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    duration_ms: 867,
    num_turns: 2,
    total_cost_usd: 0.0005,
    usage: {
      input_tokens: 2,
      cache_creation_input_tokens: 2538,
      cache_read_input_tokens: 1069,
      output_tokens: 53,
    },
    permission_denials: [],
    terminal_reason: "completed",
    api_error_status: null,
    result: '{"answer":"ok"}',
    structured_output: { answer: "ok" },
    session_id: "<SESSION>",
    ...overrides,
  });
}

export const STRUCTURED_SUCCESS = [
  init(),
  toolUse("toolu_so", "StructuredOutput", { answer: "ok" }),
  toolResult("toolu_so", "Structured output provided successfully", { decision: "accept" }),
  rateLimit("allowed"),
  result(),
];
