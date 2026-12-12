import { posix, win32 } from "node:path";
import { contentIdSchema, hostnameSchema } from "@learn-rig/contract";
import semver from "semver";
import { z } from "zod";

/**
 * The agent boundary's types (plan §4 "Agent Sandbox Profile", §6). Everything here is
 * agent-neutral: no vendor tool names, flags or event shapes.
 */

/** Path rules differ by OS; pure code takes the platform as an argument so tests cover both. */
export type AgentPlatform = "win32" | "posix";

/** Maps `process.platform` to the path family it uses. */
export function toAgentPlatform(platform: NodeJS.Platform): AgentPlatform {
  return platform === "win32" ? "win32" : "posix";
}

/** True for a UNC or device path (`\\server\share`, `//server/share`, `\\?\C:\`). */
export function isUncPath(path: string): boolean {
  return /^[\\/]{2}/.test(path);
}

/**
 * True when `path` is absolute and already normalized for the platform: a drive-letter path on
 * Windows (never UNC), a `/`-rooted path on POSIX, with no `.`/`..` segments, doubled
 * separators or trailing separator (except a root).
 */
export function isAbsoluteFor(platform: AgentPlatform, path: string): boolean {
  if (path.includes("\0")) {
    return false;
  }
  if (platform === "win32") {
    if (isUncPath(path) || !/^[A-Za-z]:\\/.test(path)) {
      return false;
    }
    if (win32.normalize(path) !== path) {
      return false;
    }
    return path.length === 3 || !path.endsWith("\\");
  }
  if (!path.startsWith("/") || posix.normalize(path) !== path) {
    return false;
  }
  return path === "/" || !path.endsWith("/");
}

/** True when `child` is `parent` or lies inside it (case-insensitive on Windows). */
export function isSameOrInside(platform: AgentPlatform, child: string, parent: string): boolean {
  const fold = (value: string) => (platform === "win32" ? value.toLowerCase() : value);
  const sep = platform === "win32" ? "\\" : "/";
  const c = fold(child);
  const p = fold(parent);
  if (c === p) {
    return true;
  }
  return c.startsWith(p.endsWith(sep) ? p : `${p}${sep}`);
}

const KIB = 1024;
const MIB = 1024 * KIB;

/** Largest prompt sent on stdin. */
export const MAX_PROMPT_BYTES = MIB;
/** Largest op skill text. */
export const MAX_INSTRUCTIONS_BYTES = 256 * KIB;
/** `tool_result.content` is cut to this many characters. */
export const MAX_TOOL_RESULT_CHARS = 64 * KIB;
/** `error.detail` holds at most this many characters of the agent's stderr. */
export const MAX_ERROR_DETAIL_CHARS = 4 * KIB;

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

/** A path string; absoluteness is checked per platform by `validateProfile`. */
const pathStringSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes("\0"), { message: "path must not contain NUL" });

/** A program for a stdio MCP server: an absolute path or a bare program name. */
const commandSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (value) =>
      /^[A-Za-z0-9._+-]+$/.test(value) && !value.startsWith("-")
        ? true
        : isAbsoluteFor("posix", value) || isAbsoluteFor("win32", value),
    { message: "command must be an absolute path or a bare program name" },
  );

const stringMapSchema = z.record(z.string(), z.string());

/** An http MCP server url: `https:`, or plain `http:` to the loopback host only. */
const mcpUrlSchema = z
  .string()
  .max(2048)
  .refine(
    (value) => {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        return false;
      }
      if (url.username !== "" || url.password !== "") {
        return false;
      }
      if (url.protocol === "https:") {
        return true;
      }
      return url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
    },
    { message: "url must be https, or http to 127.0.0.1 or localhost" },
  );

/** A user-owned MCP server entry from the source registry (plan §4). */
export const mcpServerDefinitionSchema = z.discriminatedUnion("transport", [
  z.strictObject({
    transport: z.literal("stdio"),
    id: contentIdSchema,
    command: commandSchema,
    args: z.array(z.string().max(4096)).default([]),
    env: stringMapSchema.default({}),
  }),
  z.strictObject({
    transport: z.literal("http"),
    id: contentIdSchema,
    url: mcpUrlSchema,
    headers: stringMapSchema.default({}),
  }),
]);
export type McpServerDefinition = z.infer<typeof mcpServerDefinitionSchema>;

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const dups = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      dups.add(value);
    }
    seen.add(value);
  }
  return [...dups];
}

/**
 * What one agent run may do (plan §6). There is deliberately no field for shell, code,
 * notebooks, subagents or arbitrary tool names: a profile that runs code cannot be written.
 */
export const agentSandboxProfileSchema = z
  .strictObject({
    workspace: pathStringSchema,
    files: z.strictObject({ read: z.boolean(), write: z.boolean() }),
    localSources: z
      .array(z.strictObject({ id: contentIdSchema, root: pathStringSchema }))
      .default([]),
    web: z.strictObject({
      fetchDomains: z.array(hostnameSchema).default([]),
      search: z.boolean().default(false),
    }),
    mcpServers: z.array(mcpServerDefinitionSchema).default([]),
  })
  .superRefine((profile, ctx) => {
    const checks: [string, string[]][] = [
      ["localSources", profile.localSources.map((source) => source.id)],
      ["mcpServers", profile.mcpServers.map((server) => server.id)],
      ["web.fetchDomains", profile.web.fetchDomains],
    ];
    for (const [field, values] of checks) {
      for (const dup of duplicates(values)) {
        ctx.addIssue({ code: "custom", path: field.split("."), message: `duplicate \`${dup}\`` });
      }
    }
  });
export type AgentSandboxProfile = z.infer<typeof agentSandboxProfileSchema>;
export type AgentSandboxProfileInput = z.input<typeof agentSandboxProfileSchema>;

/** A model name as the agent accepts it; never something that could read as a flag. */
const modelSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]*$/, { message: "model must be a plain model name" });

/** One agent run, agent-neutral. */
export const agentRunSpecSchema = z.strictObject({
  op: contentIdSchema,
  opVersion: z
    .string()
    .refine((value) => semver.valid(value) !== null, { message: "opVersion must be semver" }),
  prompt: z
    .string()
    .min(1)
    .refine((value) => utf8Bytes(value) <= MAX_PROMPT_BYTES, {
      message: "prompt must be at most 1 MiB",
    }),
  instructions: z
    .string()
    .refine((value) => utf8Bytes(value) <= MAX_INSTRUCTIONS_BYTES, {
      message: "instructions must be at most 256 KiB",
    })
    .optional(),
  profile: agentSandboxProfileSchema,
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  model: modelSchema.optional(),
  maxBudgetUsd: z.number().positive().finite(),
  timeoutMs: z.number().int().positive().optional(),
});
export type AgentRunSpec = z.infer<typeof agentRunSpecSchema>;
export type AgentRunSpecInput = z.input<typeof agentRunSpecSchema>;

/** The detected agent: stored by FEAT-004 on the job row and in commit trailers. */
export const agentInfoSchema = z.strictObject({
  adapter: z.string().min(1),
  version: z.string().min(1),
  executable: z.string().min(1),
});
export type AgentInfo = z.infer<typeof agentInfoSchema>;

/** What `describe()` returns for a dry run: secrets redacted, prompt replaced by its size. */
export interface AgentInvocationDescription {
  readonly adapter: string;
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd: string;
  /** Names of the environment variables passed to the agent (values are never shown). */
  readonly envKeys: readonly string[];
  /** Files written to the private run folder, by name, with secrets redacted. */
  readonly files: Readonly<Record<string, string>>;
  /** `<stdin: N bytes>`. */
  readonly stdin: string;
}

export const AGENT_ERROR_CODES = [
  "agent_missing",
  "agent_unsupported",
  "auth_required",
  "usage_limited",
  "budget_exceeded",
  "max_turns",
  "structured_output_missing",
  "isolation_violation",
  "argv_too_long",
  "invalid_spec",
  "protocol",
  "aborted",
  "timeout",
  "agent_failed",
] as const;
export const agentErrorCodeSchema = z.enum(AGENT_ERROR_CODES);
export type AgentErrorCode = z.infer<typeof agentErrorCodeSchema>;

/** A normalized tool, so the source recorder never parses vendor tool names. */
export const agentToolRefSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("file_read"), path: z.string().optional() }),
  z.strictObject({ kind: z.literal("file_write"), path: z.string().optional() }),
  z.strictObject({ kind: z.literal("web_fetch"), url: z.string().optional() }),
  z.strictObject({ kind: z.literal("web_search"), query: z.string().optional() }),
  z.strictObject({ kind: z.literal("mcp"), server: contentIdSchema, tool: z.string().min(1) }),
  z.strictObject({ kind: z.literal("other"), name: z.string().min(1) }),
]);
export type AgentToolRef = z.infer<typeof agentToolRefSchema>;

const seq = z.number().int().nonnegative();
const count = z.number().int().nonnegative();

export const agentEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), seq, text: z.string() }),
  z.strictObject({
    type: z.literal("tool_call"),
    seq,
    id: z.string().min(1),
    tool: agentToolRefSchema,
    input: z.unknown(),
  }),
  z.strictObject({
    type: z.literal("tool_result"),
    seq,
    id: z.string().min(1),
    isError: z.boolean(),
    denied: z.boolean(),
    content: z.string().max(MAX_TOOL_RESULT_CHARS),
    truncated: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal("structured_output"), seq, value: z.unknown() }),
  z.strictObject({
    type: z.literal("usage"),
    seq,
    inputTokens: count,
    outputTokens: count,
    cacheReadTokens: count,
    cacheWriteTokens: count,
    costUsd: z.number().nonnegative().optional(),
  }),
  z.strictObject({
    type: z.literal("error"),
    seq,
    code: agentErrorCodeSchema,
    message: z.string(),
    retryable: z.boolean(),
    resetsAt: z.iso.datetime().optional(),
    detail: z.string().max(MAX_ERROR_DETAIL_CHARS).optional(),
  }),
  z.strictObject({
    type: z.literal("agent_specific"),
    seq,
    adapter: z.string().min(1),
    kind: z.string().min(1),
    data: z.unknown(),
  }),
  z.strictObject({
    type: z.literal("done"),
    seq,
    ok: z.boolean(),
    durationMs: z.number().nonnegative(),
    numTurns: count.optional(),
    denials: z.array(z.strictObject({ toolCallId: z.string(), tool: agentToolRefSchema })),
  }),
]);
export type AgentEvent = z.infer<typeof agentEventSchema>;
export type AgentEventType = AgentEvent["type"];

/** Omit that distributes over a union, so each event variant keeps its own fields. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An event before the stream assigns its `seq`. */
export type AgentEventDraft = DistributiveOmit<AgentEvent, "seq">;

/** The `error` event fields, without `seq`. */
export type AgentErrorDraft = Extract<AgentEventDraft, { type: "error" }>;
