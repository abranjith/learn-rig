import { contentIdSchema, hostnameSchema } from "@learn-rig/contract";
import {
  isAbsoluteFor,
  isSameOrInside,
  isUncPath,
  type McpServerDefinition,
  mcpServerDefinitionSchema,
  type PathPlatform,
  toPathPlatform,
} from "@learn-rig/contract/node";
import semver from "semver";
import { z } from "zod";

/**
 * The agent boundary's types (plan §4 "Agent Sandbox Profile", §6). Everything here is
 * agent-neutral: no vendor tool names, flags or event shapes.
 */

/** Path rules differ by OS; pure code takes the platform as an argument so tests cover both. */
export type AgentPlatform = PathPlatform;

/** Maps `process.platform` to the path family it uses. */
export function toAgentPlatform(platform: NodeJS.Platform): AgentPlatform {
  return toPathPlatform(platform);
}

// The path helpers and the MCP server schema live in `@learn-rig/contract/node` (FEAT-004 D2),
// so the CLI and the server can use them without importing the runner.
export {
  isAbsoluteFor,
  isSameOrInside,
  isUncPath,
  type McpServerDefinition,
  mcpServerDefinitionSchema,
};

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
 * The only ops that may ask for the open web (FEAT-023): the ones that find sources and propose
 * a plan. Every op that writes lessons stays on the rig's own sources.
 */
export const OPEN_WEB_OPS: readonly string[] = ["new", "revise", "research"];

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
      /**
       * Open any public page, through learn-rig's own page tool. Never together with private
       * data: a malicious page could otherwise have the agent send it somewhere.
       */
      open: z.boolean().default(false),
      /** Sites the run never contacts, also below an allowed one, with their subdomains. */
      deniedDomains: z.array(hostnameSchema).optional(),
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
    if (profile.web.open) {
      for (const [field, values] of checks) {
        if (values.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: field.split("."),
            message: "must be empty when the open web is allowed",
          });
        }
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

/** The running page tool of one open-web run: this computer only, with a random token. */
const pageToolSchema = z.strictObject({
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{1,5}\/mcp$/, {
    message: "must be http://127.0.0.1:<port>/mcp",
  }),
  token: z.string().regex(/^[A-Za-z0-9_-]{43,}$/, {
    message: "must be 43 or more base64url characters",
  }),
});

/** One agent run, agent-neutral. */
export const agentRunSpecSchema = z
  .strictObject({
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
    /** Needed to run (not to describe) a profile with `web.open`; not allowed otherwise. */
    pageTool: pageToolSchema.optional(),
  })
  .superRefine((spec, ctx) => {
    if (spec.profile.web.open && !OPEN_WEB_OPS.includes(spec.op)) {
      ctx.addIssue({
        code: "custom",
        path: ["profile", "web", "open"],
        message: `the op \`${spec.op}\` may not use the open web`,
      });
    }
    if (spec.pageTool !== undefined && !spec.profile.web.open) {
      ctx.addIssue({
        code: "custom",
        path: ["pageTool"],
        message: "is only for a profile that allows the open web",
      });
    }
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
  /** The agent has started and passed its checks; `model` is the one it really uses. */
  z.strictObject({ type: z.literal("started"), seq, model: z.string().min(1).max(200) }),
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
