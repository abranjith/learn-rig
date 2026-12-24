import { posix, win32 } from "node:path";
import type {
  AgentErrorDraft,
  AgentInfo,
  AgentInvocationDescription,
  AgentPlatform,
  AgentRunSpec,
} from "../../agent/types.js";
import { PAGE_TOOL_NAME, PAGE_TOOL_SERVER_ID } from "../../sources/page-tool.js";
import { buildAgentEnv, reachLocalServer } from "./env.js";
import type { ExecutableKind } from "./executable.js";

/**
 * Claude Code tool names and permission rules: the only place they are written down
 * (FEAT-003 spec, TASK-003 tool table). Pinned per supported version; see ISOLATION.md.
 */
export const CLAUDE_TOOLS = {
  fileRead: ["Read", "Glob", "Grep"],
  fileWrite: ["Write", "Edit"],
  webFetch: "WebFetch",
  webSearch: "WebSearch",
  /** Reported in init when `--json-schema` is given; never emitted as a tool call. */
  structuredOutput: "StructuredOutput",
  /** Read rules for the workspace. Form pinned by the live test (TASK-006). */
  workspaceReadRules: ["Read(./**)"],
  /** Write rules for the workspace. Verified on 2.1.327 (absolute forms did not match). */
  workspaceWriteRules: ["Edit(./**)"],
  webFetchRule: (domain: string) => `WebFetch(domain:${domain})`,
  /** Two rules: the first matches only the host itself, the second only hosts below it. */
  webFetchDenyRules: (domain: string) => [
    `WebFetch(domain:${domain})`,
    `WebFetch(domain:*.${domain})`,
  ],
  webSearchRule: "WebSearch",
  mcpRule: (serverId: string) => `mcp__${serverId}`,
  mcpToolPrefix: (serverId: string) => `mcp__${serverId}__`,
  /** learn-rig's page tool in an open-web run: this one tool, not the whole server. */
  pageTool: `mcp__${PAGE_TOOL_SERVER_ID}__${PAGE_TOOL_NAME}`,
} as const;

/** Denied on every run, whatever the profile (belt and braces). */
export const ALWAYS_DENIED = [
  "Bash",
  "PowerShell",
  "NotebookEdit",
  "Agent",
  "Task",
  "Skill",
  "SlashCommand",
  "KillShell",
  "BashOutput",
] as const;

/** Tools that run commands or code, or start other agents. Never in `--tools`. */
export const CODE_RUNNING_TOOLS: ReadonlySet<string> = new Set([
  ...ALWAYS_DENIED,
  "REPL",
  "Monitor",
  "Workflow",
]);

/** File names inside the private run folder. */
export const RUN_FILES = { mcp: "mcp.json", instructions: "instructions.md" } as const;

/** What the startup isolation check expects to see in the agent's init event. */
export interface StreamExpectation {
  readonly version: string;
  /** Built-in tools allowed in init (`--tools`, plus StructuredOutput when output is requested). */
  readonly tools: ReadonlySet<string>;
  readonly mcpServerIds: ReadonlySet<string>;
  /** An open-web run: learn-rig's page tool must be there, and only then may be. */
  readonly pageTool: boolean;
  /** Workspace and local source roots. */
  readonly folders: readonly string[];
  readonly outputRequested: boolean;
  readonly platform: AgentPlatform;
}

export interface ClaudeInvocation {
  readonly executable: string;
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  /** Files to write into the run folder before spawning, by name. */
  readonly files: Readonly<Record<string, string>>;
  readonly stdin: string;
  readonly expectation: StreamExpectation;
}

export type InvocationResult =
  | { readonly ok: true; readonly invocation: ClaudeInvocation }
  | { readonly ok: false; readonly error: AgentErrorDraft };

/** Shown in descriptions instead of the page tool's address, which exists only during a run. */
const PAGE_TOOL_PLACEHOLDER = "http://127.0.0.1:<port>/mcp";

function mcpConfig(spec: AgentRunSpec, redact: boolean): string {
  const { mcpServers: servers, web } = spec.profile;
  const hide = (map: Readonly<Record<string, string>>) =>
    redact ? Object.fromEntries(Object.keys(map).map((key) => [key, "<redacted>"])) : map;
  const entries = servers.map((server) =>
    server.transport === "stdio"
      ? [
          server.id,
          { type: "stdio", command: server.command, args: server.args, env: hide(server.env) },
        ]
      : [server.id, { type: "http", url: server.url, headers: hide(server.headers) }],
  );
  if (web.open) {
    const tool = redact ? undefined : spec.pageTool;
    entries.push([
      PAGE_TOOL_SERVER_ID,
      {
        type: "http",
        url: tool?.url ?? PAGE_TOOL_PLACEHOLDER,
        headers: { Authorization: tool === undefined ? "<redacted>" : `Bearer ${tool.token}` },
      },
    ]);
  }
  return `${JSON.stringify({ mcpServers: Object.fromEntries(entries) }, null, 2)}\n`;
}

/** The `--tools` list and `--allowedTools` rules for a profile, in a stable order. */
export function toolsForProfile(spec: AgentRunSpec): { tools: string[]; allowed: string[] } {
  const { profile } = spec;
  const tools: string[] = [];
  const allowed: string[] = [];
  const addTools = (names: readonly string[]) => {
    for (const name of names) {
      if (!tools.includes(name)) {
        tools.push(name);
      }
    }
  };
  if (profile.files.read) {
    addTools(CLAUDE_TOOLS.fileRead);
    allowed.push(...CLAUDE_TOOLS.workspaceReadRules);
  }
  if (profile.files.write) {
    addTools(CLAUDE_TOOLS.fileWrite);
    allowed.push(...CLAUDE_TOOLS.workspaceWriteRules);
  }
  if (profile.localSources.length > 0) {
    addTools(CLAUDE_TOOLS.fileRead);
  }
  if (profile.web.fetchDomains.length > 0) {
    addTools([CLAUDE_TOOLS.webFetch]);
    allowed.push(...profile.web.fetchDomains.map(CLAUDE_TOOLS.webFetchRule));
  }
  if (profile.web.search) {
    addTools([CLAUDE_TOOLS.webSearch]);
    allowed.push(CLAUDE_TOOLS.webSearchRule);
  }
  allowed.push(...profile.mcpServers.map((server) => CLAUDE_TOOLS.mcpRule(server.id)));
  if (profile.web.open) {
    allowed.push(CLAUDE_TOOLS.pageTool);
  }
  return { tools, allowed };
}

/**
 * Builds the `claude` command for one run (pure). The prompt goes on stdin and the skill text
 * into a file, so neither is ever in argv; MCP secrets go into `mcp.json` in the private run
 * folder, never argv. Returns `invalid_spec` if a code-running tool would be made available.
 */
export function buildClaudeInvocation(
  spec: AgentRunSpec,
  info: AgentInfo,
  runDir: string,
  platform: AgentPlatform,
  parentEnv: Readonly<Record<string, string | undefined>> = {},
): InvocationResult {
  const paths = platform === "win32" ? win32 : posix;
  const { profile } = spec;
  const { tools, allowed } = toolsForProfile(spec);
  const codeTool = tools.find((tool) => CODE_RUNNING_TOOLS.has(tool));
  if (codeTool !== undefined) {
    return {
      ok: false,
      error: {
        type: "error",
        code: "invalid_spec",
        message: `refusing to make code-running tool ${codeTool} available`,
        retryable: false,
      },
    };
  }

  const argv: string[] = [
    "--print",
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    "--restricted",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    paths.join(runDir, RUN_FILES.mcp),
    "--disable-slash-commands",
    "--no-session-persistence",
    "--max-budget-usd",
    String(spec.maxBudgetUsd),
    "--tools",
    tools.join(","),
  ];
  if (allowed.length > 0) {
    argv.push("--allowedTools", ...allowed);
  }
  argv.push("--disallowedTools", ...ALWAYS_DENIED);
  if (profile.web.open) {
    // Its address rules aren't documented; the page tool is the only way to a page.
    argv.push(CLAUDE_TOOLS.webFetch);
  } else if (tools.includes(CLAUDE_TOOLS.webFetch)) {
    argv.push(...(profile.web.deniedDomains ?? []).flatMap(CLAUDE_TOOLS.webFetchDenyRules));
  }
  for (const source of profile.localSources) {
    argv.push("--add-dir", source.root);
  }
  const files: Record<string, string> = { [RUN_FILES.mcp]: mcpConfig(spec, false) };
  if (spec.instructions !== undefined) {
    files[RUN_FILES.instructions] = spec.instructions;
    argv.push("--append-system-prompt-file", paths.join(runDir, RUN_FILES.instructions));
  }
  if (spec.outputSchema !== undefined) {
    argv.push("--json-schema", JSON.stringify(spec.outputSchema));
  }
  if (spec.model !== undefined) {
    argv.push("--model", spec.model);
  }

  const outputRequested = spec.outputSchema !== undefined;
  const expectedTools = new Set(tools);
  if (outputRequested) {
    expectedTools.add(CLAUDE_TOOLS.structuredOutput);
  }
  return {
    ok: true,
    invocation: {
      executable: info.executable,
      argv,
      env: profile.web.open
        ? reachLocalServer(buildAgentEnv(parentEnv, platform), platform)
        : buildAgentEnv(parentEnv, platform),
      cwd: profile.workspace,
      files,
      stdin: spec.prompt,
      expectation: {
        version: info.version,
        tools: expectedTools,
        mcpServerIds: new Set(profile.mcpServers.map((server) => server.id)),
        pageTool: profile.web.open,
        folders: [profile.workspace, ...profile.localSources.map((source) => source.root)],
        outputRequested,
        platform,
      },
    },
  };
}

/** Placeholder for the run folder in descriptions; the real one is created per run. */
export const RUN_DIR_PLACEHOLDER = "<RUNDIR>";

/**
 * The invocation as FEAT-004's dry run prints it: MCP env and header values redacted, the
 * prompt and skill text replaced by their sizes, environment values never shown.
 * Throws when the spec would be refused.
 */
export function describeInvocation(
  spec: AgentRunSpec,
  info: AgentInfo,
  platform: AgentPlatform,
  parentEnv: Readonly<Record<string, string | undefined>> = {},
  runDir = RUN_DIR_PLACEHOLDER,
): AgentInvocationDescription {
  const result = buildClaudeInvocation(spec, info, runDir, platform, parentEnv);
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  const { invocation } = result;
  const files: Record<string, string> = {
    [RUN_FILES.mcp]: mcpConfig(spec, true),
  };
  if (spec.instructions !== undefined) {
    files[RUN_FILES.instructions] = `<file: ${Buffer.byteLength(spec.instructions, "utf8")} bytes>`;
  }
  return {
    adapter: info.adapter,
    executable: invocation.executable,
    argv: invocation.argv,
    cwd: invocation.cwd,
    envKeys: Object.keys(invocation.env).sort(),
    files,
    stdin: `<stdin: ${Buffer.byteLength(spec.prompt, "utf8")} bytes>`,
  };
}

/** Command-line limits (characters on Windows, bytes on POSIX). */
export const ARGV_LIMITS = { win32Native: 32_000, win32CmdShim: 8_000, posix: 128 * 1024 } as const;

/** Windows quotes most arguments; `cmd.exe` also escapes its metacharacters with `^`. */
function windowsArgLength(arg: string, cmdShim: boolean): number {
  const meta = cmdShim ? (arg.match(/[\s"^&|<>()%!]/g) ?? []).length : 0;
  const quotes = (arg.match(/"/g) ?? []).length;
  return arg.length + quotes + meta + 3;
}

/**
 * Checks that the command line fits the OS limit: 32,000 characters for a native Windows
 * program, 8,000 through a `.cmd` shim, 128 KiB on POSIX. Returns an `argv_too_long` error
 * naming the size and the biggest argument (usually `--json-schema`), or null when it fits.
 */
export function checkArgvLength(
  executable: string,
  kind: ExecutableKind,
  argv: readonly string[],
  platform: AgentPlatform,
): AgentErrorDraft | null {
  const all = [executable, ...argv];
  let size: number;
  let limit: number;
  if (platform === "win32") {
    const cmdShim = kind === "cmd-shim";
    limit = cmdShim ? ARGV_LIMITS.win32CmdShim : ARGV_LIMITS.win32Native;
    size = all.reduce((sum, arg) => sum + windowsArgLength(arg, cmdShim), 0);
  } else {
    limit = ARGV_LIMITS.posix;
    size = all.reduce((sum, arg) => sum + Buffer.byteLength(arg, "utf8") + 1, 0);
  }
  if (size <= limit) {
    return null;
  }
  let biggest = 0;
  argv.forEach((arg, index) => {
    if (arg.length > (argv[biggest]?.length ?? 0)) {
      biggest = index;
    }
  });
  const allowed = argv.indexOf("--allowedTools");
  const rules = allowed < 0 ? [] : argv.slice(allowed + 1, argv.indexOf("--disallowedTools"));
  const sites = rules.filter((rule) => rule.startsWith("WebFetch(domain:")).join(" ").length;
  const flag = argv[biggest - 1];
  const name = flag?.startsWith("--") ? `${flag} value` : `argument ${biggest}`;
  return {
    type: "error",
    code: "argv_too_long",
    message:
      sites >= (argv[biggest]?.length ?? 0) && sites > 0
        ? "This course has too many approved sites for this computer's command line. Use rig plan edit with --block-site to remove sites you no longer need."
        : `the command line is ${size} characters, over the limit of ${limit}; the biggest argument is the ${name} (${argv[biggest]?.length ?? 0} characters)`,
    retryable: false,
  };
}
