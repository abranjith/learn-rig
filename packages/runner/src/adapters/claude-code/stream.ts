import { win32 } from "node:path";
import { contentIdSchema } from "@learn-rig/contract";
import { z } from "zod";
import {
  type AgentErrorCode,
  type AgentErrorDraft,
  type AgentEvent,
  type AgentEventDraft,
  type AgentToolRef,
  MAX_ERROR_DETAIL_CHARS,
  MAX_TOOL_RESULT_CHARS,
} from "../../agent/types.js";
import { PAGE_TOOL_SERVER_ID } from "../../sources/page-tool.js";
import { CLAUDE_CODE_ADAPTER_ID } from "./constants.js";
import { CLAUDE_TOOLS, type StreamExpectation } from "./invocation.js";

/*
 * Known Claude Code `stream-json` events (shapes verified on 2.1.327). Each is a loose object
 * with only the fields read here, so new optional fields never break parsing; a known type with
 * a wrong shape is a `protocol` error, a new type becomes `agent_specific` (spec D6).
 */
const initSchema = z.looseObject({
  type: z.literal("system"),
  subtype: z.literal("init"),
  claude_code_version: z.string(),
  /** Only shown to people, so an odd value never stops a run. */
  model: z.string().min(1).max(200).optional().catch(undefined),
  permissionMode: z.string(),
  tools: z.array(z.string()),
  mcp_servers: z.array(z.looseObject({ name: z.string(), status: z.string().optional() })),
  skills: z.array(z.unknown()),
  slash_commands: z.array(z.unknown()),
  plugins: z.array(z.looseObject({ source: z.string().optional(), name: z.string().optional() })),
  additional_directories: z.array(z.string()).optional(),
});

const systemSchema = z.looseObject({ type: z.literal("system"), subtype: z.string() });

const contentBlockSchema = z.looseObject({ type: z.string() });

const assistantSchema = z.looseObject({
  type: z.literal("assistant"),
  message: z.looseObject({ content: z.array(contentBlockSchema) }),
});

const textBlockSchema = z.looseObject({ type: z.literal("text"), text: z.string() });
const toolUseBlockSchema = z.looseObject({
  type: z.literal("tool_use"),
  id: z.string().min(1),
  name: z.string().min(1),
  input: z.unknown(),
});

const userSchema = z.looseObject({
  type: z.literal("user"),
  message: z.looseObject({ content: z.union([z.string(), z.array(contentBlockSchema)]) }),
  tool_result_meta: z
    .array(
      z.looseObject({
        id: z.string(),
        permission_decision: z.looseObject({ decision: z.string() }).optional(),
      }),
    )
    .optional(),
});

const toolResultBlockSchema = z.looseObject({
  type: z.literal("tool_result"),
  tool_use_id: z.string().min(1),
  content: z.union([z.string(), z.array(contentBlockSchema)]).optional(),
  is_error: z.boolean().optional(),
});

const rateLimitSchema = z.looseObject({
  type: z.literal("rate_limit_event"),
  rate_limit_info: z.looseObject({
    status: z.string(),
    resetsAt: z.number().optional(),
  }),
});

const count = z.number().int().nonnegative().optional();
const resultSchema = z.looseObject({
  type: z.literal("result"),
  subtype: z.string(),
  is_error: z.boolean(),
  duration_ms: z.number().nonnegative().optional(),
  num_turns: count,
  total_cost_usd: z.number().nonnegative().optional(),
  usage: z
    .looseObject({
      input_tokens: count,
      output_tokens: count,
      cache_read_input_tokens: count,
      cache_creation_input_tokens: count,
    })
    .optional(),
  structured_output: z.unknown().optional(),
  permission_denials: z
    .array(
      z.looseObject({ tool_use_id: z.string(), tool_name: z.string(), tool_input: z.unknown() }),
    )
    .optional(),
  api_error_status: z.number().nullable().optional(),
  result: z.string().optional(),
  errors: z.array(z.string()).optional(),
});

const KNOWN_TYPES = new Set(["system", "assistant", "user", "result", "rate_limit_event"]);

/** Init fields that are large or machine-specific and never needed downstream. */
const INIT_DROPPED_FIELDS = ["capabilities", "startup_timing"];

/** Recognizes a login problem in an error message or stderr. */
const AUTH_PATTERN = /log ?in|\/login|authenticat|invalid api key/i;

/** Result subtypes (pinned from 2.1.327 recordings in TASK-006). */
const RESULT_SUBTYPE_CODES: Readonly<Record<string, AgentErrorCode>> = {
  error_max_budget_usd: "budget_exceeded",
  error_max_turns: "max_turns",
  error_max_structured_output_retries: "structured_output_missing",
};

const RETRYABLE: ReadonlySet<AgentErrorCode> = new Set([
  "usage_limited",
  "structured_output_missing",
  "timeout",
  "agent_failed",
]);

function errorDraft(
  code: AgentErrorCode,
  message: string,
  extra: { resetsAt?: string; detail?: string } = {},
): AgentErrorDraft {
  return {
    type: "error",
    code,
    message,
    retryable: RETRYABLE.has(code),
    ...(extra.resetsAt === undefined ? {} : { resetsAt: extra.resetsAt }),
    ...(extra.detail === undefined || extra.detail === ""
      ? {}
      : { detail: extra.detail.slice(-MAX_ERROR_DETAIL_CHARS) }),
  };
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function field(input: unknown, name: string): string | undefined {
  return input !== null && typeof input === "object"
    ? str((input as Record<string, unknown>)[name])
    : undefined;
}

/**
 * Maps a Claude Code tool name and input to the agent-neutral tool reference. In an open-web run
 * (`pageTool`), learn-rig's page tool is a web read like any other.
 */
export function toToolRef(name: string, input: unknown, pageTool = false): AgentToolRef {
  const opt = <K extends string>(key: K, value: string | undefined) =>
    (value === undefined ? {} : { [key]: value }) as Partial<Record<K, string>>;
  if ((CLAUDE_TOOLS.fileRead as readonly string[]).includes(name)) {
    return { kind: "file_read", ...opt("path", field(input, "file_path") ?? field(input, "path")) };
  }
  if ((CLAUDE_TOOLS.fileWrite as readonly string[]).includes(name)) {
    return { kind: "file_write", ...opt("path", field(input, "file_path")) };
  }
  if (name === CLAUDE_TOOLS.webFetch || (pageTool && name === CLAUDE_TOOLS.pageTool)) {
    return { kind: "web_fetch", ...opt("url", field(input, "url")) };
  }
  if (name === CLAUDE_TOOLS.webSearch) {
    return { kind: "web_search", ...opt("query", field(input, "query")) };
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  if (mcp?.[1] !== undefined && mcp[2] !== undefined && contentIdSchema.safeParse(mcp[1]).success) {
    return { kind: "mcp", server: mcp[1], tool: mcp[2] };
  }
  return { kind: "other", name };
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .map((block) =>
      block !== null && typeof block === "object" && (block as { type?: unknown }).type === "text"
        ? (str((block as { text?: unknown }).text) ?? "")
        : `[${String((block as { type?: unknown }).type)}]`,
    )
    .join("\n");
}

/** Folder comparison: separators and case as the platform treats them. */
function normalizeFolder(path: string, platform: StreamExpectation["platform"]): string {
  if (platform === "win32") {
    const normalized = win32.normalize(path.replaceAll("/", "\\"));
    const trimmed = normalized.length > 3 ? normalized.replace(/\\+$/, "") : normalized;
    return trimmed.toLowerCase();
  }
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** Problems found by the startup isolation check (spec D4). Empty means the run is isolated. */
export function checkIsolation(
  init: z.infer<typeof initSchema>,
  expectation: StreamExpectation,
): string[] {
  const problems: string[] = [];
  if (init.claude_code_version !== expectation.version) {
    problems.push(
      `version ${init.claude_code_version} differs from the preflight version ${expectation.version}`,
    );
  }
  if (init.permissionMode !== "dontAsk") {
    problems.push(`permission mode ${init.permissionMode}`);
  }
  for (const tool of init.tools) {
    const mcpAllowed = [...expectation.mcpServerIds].some((id) =>
      tool.startsWith(CLAUDE_TOOLS.mcpToolPrefix(id)),
    );
    const isPageTool = expectation.pageTool && tool === CLAUDE_TOOLS.pageTool;
    if (!expectation.tools.has(tool) && !mcpAllowed && !isPageTool) {
      problems.push(`tool ${tool}`);
    }
  }
  for (const server of init.mcp_servers) {
    const isPageTool = expectation.pageTool && server.name === PAGE_TOOL_SERVER_ID;
    if (!expectation.mcpServerIds.has(server.name) && !isPageTool) {
      problems.push(`MCP server ${server.name}`);
    }
  }
  if (init.skills.length > 0) {
    problems.push(`skills ${JSON.stringify(init.skills).slice(0, 200)}`);
  }
  if (init.slash_commands.length > 0) {
    problems.push(`slash commands ${JSON.stringify(init.slash_commands).slice(0, 200)}`);
  }
  for (const plugin of init.plugins) {
    if (!(plugin.source ?? "").endsWith("@builtin")) {
      problems.push(`plugin ${plugin.source ?? plugin.name ?? "(unnamed)"}`);
    }
  }
  const allowed = new Set(
    expectation.folders.map((folder) => normalizeFolder(folder, expectation.platform)),
  );
  for (const folder of init.additional_directories ?? []) {
    if (!allowed.has(normalizeFolder(folder, expectation.platform))) {
      problems.push(`folder ${folder}`);
    }
  }
  return problems;
}

/**
 * Why an open-web run can't read pages, or undefined when it can. Without this check the run
 * would go on with search only. A server that is still starting (`pending`) lists no tools yet.
 */
function pageToolProblem(
  init: z.infer<typeof initSchema>,
  expectation: StreamExpectation,
): string | undefined {
  if (!expectation.pageTool) {
    return undefined;
  }
  const server = init.mcp_servers.find(({ name }) => name === PAGE_TOOL_SERVER_ID);
  if (server === undefined) {
    return "it is not in the agent's list of servers";
  }
  if (server.status === "pending") {
    return undefined;
  }
  if (server.status !== "connected") {
    return `its status is ${server.status ?? "unknown"}`;
  }
  return init.tools.includes(CLAUDE_TOOLS.pageTool)
    ? undefined
    : "it is connected without its tool";
}

export interface StreamExit {
  readonly code: number | null;
  readonly signal: string | null;
  /** The last few KiB of the agent's stderr. */
  readonly stderrTail: string;
}

export interface ClaudeStreamParser {
  /** Feeds one stdout line; returns the events it produced. */
  push(line: string): AgentEvent[];
  /** Ends the run with an error raised outside the stream (abort, timeout, spawn failure). */
  fail(error: AgentErrorDraft): AgentEvent[];
  /** Emits an `agent_specific` note (e.g. `cleanup_failed`) before `done`. */
  note(kind: string, data: unknown): AgentEvent[];
  /** Closes the stream: classifies a missing result and emits `done` exactly once. */
  end(exit: StreamExit): AgentEvent[];
  /** True once the run must stop: an isolation violation, a protocol error or `fail()`. */
  readonly stopped: boolean;
}

/**
 * A pure, stateful parser for Claude Code `stream-json` output. It runs the startup isolation
 * check on the init event, maps events to `AgentEvent`s and classifies errors.
 */
export function createClaudeStreamParser(
  expectation: StreamExpectation,
  options: { readonly now?: () => number } = {},
): ClaudeStreamParser {
  const now = options.now ?? Date.now;
  const startedAt = now();
  let seq = 0;
  let lineNo = 0;
  let stopped = false;
  let done = false;
  let sawInit = false;
  let sawResult = false;
  let structuredOutputEmitted = false;
  const errorCodes = new Set<AgentErrorCode>();
  let durationMs: number | undefined;
  let numTurns: number | undefined;
  const toolCalls = new Map<string, AgentToolRef>();
  const hiddenToolIds = new Set<string>();
  const denials = new Map<string, AgentToolRef>();

  const emit = (drafts: AgentEventDraft[]): AgentEvent[] =>
    drafts.map((draft) => {
      if (draft.type === "error") {
        errorCodes.add(draft.code);
      }
      return { ...draft, seq: seq++ } as AgentEvent;
    });

  const specific = (kind: string, data: unknown): AgentEventDraft => ({
    type: "agent_specific",
    adapter: CLAUDE_CODE_ADAPTER_ID,
    kind,
    data,
  });

  const protocol = (message: string): AgentEvent[] => {
    stopped = true;
    return emit([errorDraft("protocol", `stream line ${lineNo}: ${message}`)]);
  };

  function onInit(event: Record<string, unknown>): AgentEventDraft[] {
    const parsed = initSchema.safeParse(event);
    if (!parsed.success) {
      return [];
    }
    sawInit = true;
    const data = Object.fromEntries(
      Object.entries(event).filter(([key]) => !INIT_DROPPED_FIELDS.includes(key)),
    );
    const drafts: AgentEventDraft[] = [specific("init", data)];
    const problems = checkIsolation(parsed.data, expectation);
    const noPageTool = pageToolProblem(parsed.data, expectation);
    if (parsed.data.claude_code_version !== expectation.version) {
      // The agent was updated between preflight and this run: an untested version (spec §2).
      stopped = true;
      drafts.push(
        errorDraft(
          "agent_unsupported",
          `Claude Code changed from ${expectation.version} to ${parsed.data.claude_code_version} after preflight; run again so the new version is checked.`,
        ),
      );
    } else if (problems.length > 0) {
      stopped = true;
      drafts.push(
        errorDraft(
          "isolation_violation",
          `Claude Code started with items outside the sandbox profile: ${problems.join("; ")}`,
        ),
      );
    } else if (noPageTool !== undefined) {
      stopped = true;
      drafts.push(
        errorDraft(
          "agent_failed",
          `Claude Code started without learn-rig's page tool: ${noPageTool}`,
        ),
      );
    } else if (parsed.data.model !== undefined) {
      drafts.push({ type: "started", model: parsed.data.model });
    }
    return drafts;
  }

  function onAssistant(event: z.infer<typeof assistantSchema>): AgentEventDraft[] {
    const drafts: AgentEventDraft[] = [];
    for (const block of event.message.content) {
      if (block.type === "thinking" || block.type === "redacted_thinking") {
        continue;
      }
      if (block.type === "text") {
        const text = textBlockSchema.safeParse(block);
        if (text.success) {
          drafts.push({ type: "text", text: text.data.text });
        }
        continue;
      }
      if (block.type === "tool_use") {
        const use = toolUseBlockSchema.safeParse(block);
        if (!use.success) {
          continue;
        }
        if (use.data.name === CLAUDE_TOOLS.structuredOutput) {
          hiddenToolIds.add(use.data.id);
          continue;
        }
        if (toolCalls.has(use.data.id)) {
          continue;
        }
        const tool = toToolRef(use.data.name, use.data.input, expectation.pageTool);
        toolCalls.set(use.data.id, tool);
        drafts.push({ type: "tool_call", id: use.data.id, tool, input: use.data.input });
        continue;
      }
      drafts.push(specific(`content/${block.type}`, block));
    }
    return drafts;
  }

  function onUser(event: z.infer<typeof userSchema>): AgentEventDraft[] {
    if (typeof event.message.content === "string") {
      return [];
    }
    const decisions = new Map(
      (event.tool_result_meta ?? []).map((meta) => [meta.id, meta.permission_decision?.decision]),
    );
    const drafts: AgentEventDraft[] = [];
    for (const block of event.message.content) {
      if (block.type !== "tool_result") {
        continue;
      }
      const result = toolResultBlockSchema.safeParse(block);
      if (!result.success || hiddenToolIds.has(result.data.tool_use_id)) {
        continue;
      }
      const id = result.data.tool_use_id;
      const tool = toolCalls.get(id);
      if (tool === undefined) {
        drafts.push(specific("orphan_tool_result", { id }));
        continue;
      }
      const decision = decisions.get(id);
      const denied = decision === "reject" || decision === "deny";
      if (denied) {
        denials.set(id, tool);
      }
      const text = toolResultText(result.data.content);
      const truncated = text.length > MAX_TOOL_RESULT_CHARS;
      drafts.push({
        type: "tool_result",
        id,
        isError: result.data.is_error === true,
        denied,
        content: truncated ? text.slice(0, MAX_TOOL_RESULT_CHARS) : text,
        ...(truncated ? { truncated: true } : {}),
      });
    }
    return drafts;
  }

  function onRateLimit(event: z.infer<typeof rateLimitSchema>): AgentEventDraft[] {
    const info = event.rate_limit_info;
    // `allowed_warning` still lets the run continue; only a refusal stops it.
    if (info.status === "allowed" || info.status === "allowed_warning") {
      return [specific("rate_limit", info)];
    }
    if (errorCodes.has("usage_limited")) {
      return [specific("rate_limit", info)];
    }
    const resetsAt =
      info.resetsAt === undefined ? undefined : new Date(info.resetsAt * 1000).toISOString();
    return [
      errorDraft(
        "usage_limited",
        `Claude Code usage limit reached (${info.status})${resetsAt === undefined ? "" : `; resets at ${resetsAt}`}`,
        resetsAt === undefined ? {} : { resetsAt },
      ),
    ];
  }

  function classifyResult(result: z.infer<typeof resultSchema>): AgentErrorDraft | undefined {
    const failed = result.is_error || result.subtype !== "success";
    const text = (result.errors?.join("; ") || result.result || result.subtype).slice(0, 1000);
    if (!failed) {
      if (expectation.outputRequested && !structuredOutputEmitted) {
        return errorDraft(
          "structured_output_missing",
          "the run ended without the requested structured output",
        );
      }
      return undefined;
    }
    const bySubtype = RESULT_SUBTYPE_CODES[result.subtype];
    if (bySubtype !== undefined) {
      return errorDraft(bySubtype, `Claude Code stopped: ${result.subtype}`, { detail: text });
    }
    const status = result.api_error_status;
    if (status === 401 || status === 403 || AUTH_PATTERN.test(text)) {
      return errorDraft("auth_required", "Claude Code is not logged in or its login was refused", {
        detail: text,
      });
    }
    if (status === 429) {
      return errorDraft("usage_limited", "Claude Code usage or rate limit reached", {
        detail: text,
      });
    }
    return errorDraft("agent_failed", `Claude Code failed: ${text}`);
  }

  function onResult(result: z.infer<typeof resultSchema>): AgentEventDraft[] {
    if (sawResult) {
      return [specific("extra_result", { subtype: result.subtype })];
    }
    sawResult = true;
    durationMs = result.duration_ms;
    numTurns = result.num_turns;
    const drafts: AgentEventDraft[] = [];
    if (result.structured_output !== undefined && result.structured_output !== null) {
      structuredOutputEmitted = true;
      drafts.push({ type: "structured_output", value: result.structured_output });
    }
    const usage = result.usage ?? {};
    drafts.push({
      type: "usage",
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      ...(result.total_cost_usd === undefined ? {} : { costUsd: result.total_cost_usd }),
    });
    for (const denial of result.permission_denials ?? []) {
      if (!denials.has(denial.tool_use_id)) {
        denials.set(
          denial.tool_use_id,
          toToolRef(denial.tool_name, denial.tool_input, expectation.pageTool),
        );
      }
    }
    const error = classifyResult(result);
    if (error !== undefined && !errorCodes.has(error.code)) {
      drafts.push(error);
    }
    return drafts;
  }

  function push(line: string): AgentEvent[] {
    lineNo += 1;
    if (stopped || done) {
      return [];
    }
    const trimmed = line.trim();
    if (trimmed === "") {
      return [];
    }
    let event: unknown;
    try {
      event = JSON.parse(trimmed);
    } catch {
      return protocol("not JSON");
    }
    if (event === null || typeof event !== "object" || Array.isArray(event)) {
      return protocol("not a JSON object");
    }
    const type = (event as { type?: unknown }).type;
    if (typeof type !== "string") {
      return protocol("no event type");
    }
    if (!KNOWN_TYPES.has(type)) {
      return emit([specific(type, event)]);
    }
    const record = event as Record<string, unknown>;
    switch (type) {
      case "system": {
        const system = systemSchema.safeParse(event);
        if (!system.success) {
          return protocol("system event with a wrong shape");
        }
        if (system.data.subtype === "init") {
          if (sawInit) {
            return protocol("a second init event");
          }
          const drafts = onInit(record);
          return drafts.length === 0 ? protocol("init event with a wrong shape") : emit(drafts);
        }
        return emit([specific(`system/${system.data.subtype}`, event)]);
      }
      case "rate_limit_event": {
        const parsed = rateLimitSchema.safeParse(event);
        return parsed.success
          ? emit(onRateLimit(parsed.data))
          : protocol("rate_limit_event with a wrong shape");
      }
      default:
        break;
    }
    if (!sawInit) {
      return protocol(`${type} event before the init event`);
    }
    if (type === "assistant") {
      const parsed = assistantSchema.safeParse(event);
      return parsed.success
        ? emit(onAssistant(parsed.data))
        : protocol("assistant event with a wrong shape");
    }
    if (type === "user") {
      const parsed = userSchema.safeParse(event);
      return parsed.success ? emit(onUser(parsed.data)) : protocol("user event with a wrong shape");
    }
    const parsed = resultSchema.safeParse(event);
    return parsed.success
      ? emit(onResult(parsed.data))
      : protocol("result event with a wrong shape");
  }

  function fail(error: AgentErrorDraft): AgentEvent[] {
    if (done) {
      return [];
    }
    stopped = true;
    return emit([error]);
  }

  function note(kind: string, data: unknown): AgentEvent[] {
    return done ? [] : emit([specific(kind, data)]);
  }

  function end(exit: StreamExit): AgentEvent[] {
    if (done) {
      return [];
    }
    const drafts: AgentEventDraft[] = [];
    if (!sawResult && errorCodes.size === 0) {
      const tail = exit.stderrTail.slice(-MAX_ERROR_DETAIL_CHARS);
      const how =
        exit.signal !== null
          ? `was ended by ${exit.signal}`
          : exit.code === 0
            ? "exited without a result"
            : `exited with code ${exit.code ?? "unknown"} without a result`;
      drafts.push(
        AUTH_PATTERN.test(tail)
          ? errorDraft(
              "auth_required",
              "Claude Code is not logged in. Run `claude` and log in, then retry.",
              { detail: tail },
            )
          : errorDraft("agent_failed", `Claude Code ${how}`, { detail: tail }),
      );
    }
    const events = emit(drafts);
    done = true;
    stopped = true;
    events.push({
      type: "done",
      seq: seq++,
      ok: errorCodes.size === 0,
      durationMs: durationMs ?? Math.max(0, now() - startedAt),
      ...(numTurns === undefined ? {} : { numTurns }),
      denials: [...denials].map(([toolCallId, tool]) => ({ toolCallId, tool })),
    });
    return events;
  }

  return {
    push,
    fail,
    note,
    end,
    get stopped() {
      return stopped;
    },
  };
}
