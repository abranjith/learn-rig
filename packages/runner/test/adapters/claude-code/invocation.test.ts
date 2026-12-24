import { describe, expect, it } from "vitest";
import {
  ALWAYS_DENIED,
  ARGV_LIMITS,
  buildClaudeInvocation,
  CODE_RUNNING_TOOLS,
  checkArgvLength,
  describeInvocation,
  RUN_FILES,
  toolsForProfile,
} from "../../../src/adapters/claude-code/invocation.js";
import { NO_TOOLS } from "../../../src/agent/profile.js";
import type { AgentInfo, AgentPlatform, AgentRunSpec } from "../../../src/agent/types.js";
import { OPS, type OpCase, PAGE_TOOL, PLACEHOLDER, PROMPT, SECRET, specFor } from "./profiles.js";

const INFO: AgentInfo = { adapter: "claude-code", version: "2.1.327", executable: "claude" };
const PLATFORMS: AgentPlatform[] = ["win32", "posix"];

function build(spec: AgentRunSpec, platform: AgentPlatform, env = {}) {
  const result = buildClaudeInvocation(spec, INFO, PLACEHOLDER[platform].runDir, platform, env);
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.invocation;
}

function flagValues(argv: readonly string[], flag: string): string[] {
  const index = argv.indexOf(flag);
  if (index < 0) {
    return [];
  }
  const values: string[] = [];
  for (const arg of argv.slice(index + 1)) {
    if (arg.startsWith("--")) {
      break;
    }
    values.push(arg);
  }
  return values;
}

describe.each(PLATFORMS)("argv snapshots on %s", (platform) => {
  it.each(OPS)("%s", (op) => {
    const invocation = build(specFor(op, platform), platform);
    expect(invocation.argv).toMatchSnapshot();
  });
});

describe.each(PLATFORMS)("invariants on %s", (platform) => {
  it.each(OPS)("%s keeps every safety flag", (op) => {
    const spec = specFor(op, platform);
    const { argv, stdin, files, cwd } = build(spec, platform);
    const joined = argv.join("\u0000");
    for (const [flag, value] of [
      ["--permission-mode", "dontAsk"],
      ["--permission-prompts", "none"],
      ["--output-format", "stream-json"],
      ["--setting-sources", ""],
    ] as const) {
      expect(argv[argv.indexOf(flag) + 1]).toBe(value);
    }
    for (const flag of [
      "--print",
      "--verbose",
      "--restricted",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--no-session-persistence",
      "--mcp-config",
      "--tools",
      "--disallowedTools",
    ]) {
      expect(argv).toContain(flag);
    }
    expect(argv[argv.indexOf("--max-budget-usd") + 1]).toBe("0.5");
    for (const forbidden of [
      "bypassPermissions",
      "--dangerously-skip-permissions",
      "--allow-dangerously-skip-permissions",
      "--bare",
      "--continue",
      "--resume",
      "--safe-mode",
      "--settings",
      "--plugin-dir",
    ]) {
      expect(argv).not.toContain(forbidden);
    }
    const tools = (argv[argv.indexOf("--tools") + 1] ?? "").split(",").filter(Boolean);
    expect(tools.filter((tool) => CODE_RUNNING_TOOLS.has(tool))).toEqual([]);
    expect(flagValues(argv, "--disallowedTools")).toEqual([
      ...ALWAYS_DENIED,
      ...(op === "research" ? ["WebFetch"] : []),
    ]);
    expect(joined).not.toContain(PAGE_TOOL.token);
    expect(joined).not.toContain(PROMPT);
    expect(joined).not.toContain(SECRET);
    expect(joined).not.toContain("placeholder skill text");
    expect(stdin).toBe(PROMPT);
    expect(cwd).toBe(PLACEHOLDER[platform].workspace);
    expect(files[RUN_FILES.instructions]).toBe(`placeholder skill text for ${op}`);
    const mcpPath = argv[argv.indexOf("--mcp-config") + 1] ?? "";
    expect(mcpPath.startsWith(PLACEHOLDER[platform].runDir)).toBe(true);
    expect(mcpPath.startsWith(PLACEHOLDER[platform].workspace)).toBe(false);
  });
});

describe("profile → tools", () => {
  it('the no-tools profile gives --tools "" and no --allowedTools', () => {
    const spec: AgentRunSpec = {
      op: "grade",
      opVersion: "1.0.0",
      prompt: PROMPT,
      profile: NO_TOOLS("/stage"),
      maxBudgetUsd: 1,
    };
    const { argv, files, expectation } = build(spec, "posix");
    expect(argv[argv.indexOf("--tools") + 1]).toBe("");
    expect(argv).not.toContain("--allowedTools");
    expect(argv).not.toContain("--add-dir");
    expect(argv).not.toContain("--append-system-prompt-file");
    expect(argv).not.toContain("--json-schema");
    expect(argv).not.toContain("--model");
    expect(JSON.parse(files[RUN_FILES.mcp] ?? "")).toEqual({ mcpServers: {} });
    expect(files[RUN_FILES.instructions]).toBeUndefined();
    expect([...expectation.tools]).toEqual([]);
    expect(expectation.outputRequested).toBe(false);
  });

  it("adds StructuredOutput to the expected tools when output is requested", () => {
    const { expectation, argv } = build(specFor("quiz", "posix"), "posix");
    expect([...expectation.tools]).toEqual(["StructuredOutput"]);
    expect(expectation.outputRequested).toBe(true);
    expect(JSON.parse(argv[argv.indexOf("--json-schema") + 1] ?? "")).toMatchObject({
      type: "object",
    });
  });

  it("maps each capability to its tools and rules", () => {
    const spec = specFor("author", "posix");
    expect(toolsForProfile(spec)).toEqual({
      tools: ["Read", "Glob", "Grep", "Write", "Edit", "WebFetch", "WebSearch"],
      allowed: [
        "Read(./**)",
        "Edit(./**)",
        "WebFetch(domain:docs.example.com)",
        "WebFetch(domain:example.org)",
        "WebSearch",
        "mcp__docs-source",
      ],
    });
    const { argv, expectation } = build(spec, "posix");
    expect(flagValues(argv, "--add-dir")).toEqual([PLACEHOLDER.posix.source]);
    expect([...expectation.mcpServerIds]).toEqual(["docs-source"]);
    expect(expectation.folders).toEqual([PLACEHOLDER.posix.workspace, PLACEHOLDER.posix.source]);
    expect(expectation.version).toBe("2.1.327");
  });

  it.each(["win32", "posix"] as const)(
    "denies a blocked site and its subdomains (%s)",
    (platform) => {
      const blocking = (op: OpCase, deniedDomains: string[]): AgentRunSpec => {
        const spec = specFor(op, platform);
        return {
          ...spec,
          profile: { ...spec.profile, web: { ...spec.profile.web, deniedDomains } },
        };
      };
      const denied = (spec: AgentRunSpec) =>
        flagValues(build(spec, platform).argv, "--disallowedTools").slice(ALWAYS_DENIED.length);
      expect(denied(blocking("author", ["lab.example.org"]))).toEqual([
        "WebFetch(domain:lab.example.org)",
        "WebFetch(domain:*.lab.example.org)",
      ]);
      // Without the agent's own web tool there is nothing to deny; an open run denies all of it.
      expect(denied(blocking("quiz", ["lab.example.org"]))).toEqual([]);
      expect(denied(blocking("research-notes", ["lab.example.org"]))).toEqual([]);
      expect(denied(blocking("research", ["lab.example.org"]))).toEqual(["WebFetch"]);
      expect(build(blocking("author", []), platform).argv).toEqual(
        build(specFor("author", platform), platform).argv,
      );
    },
  );

  it("a local source alone adds read tools but no workspace rule", () => {
    const spec: AgentRunSpec = {
      ...specFor("quiz", "posix"),
      profile: {
        ...NO_TOOLS("/stage"),
        localSources: [
          { id: "a", root: "/a" },
          { id: "b", root: "/b" },
        ],
      },
    };
    expect(toolsForProfile(spec)).toEqual({ tools: ["Read", "Glob", "Grep"], allowed: [] });
    expect(build(spec, "posix").argv.filter((arg) => arg === "--add-dir")).toHaveLength(2);
  });

  it("write without read gives only write tools", () => {
    const spec: AgentRunSpec = {
      ...specFor("quiz", "posix"),
      profile: { ...NO_TOOLS("/stage"), files: { read: false, write: true } },
    };
    expect(toolsForProfile(spec)).toEqual({ tools: ["Write", "Edit"], allowed: ["Edit(./**)"] });
  });
});

describe.each(PLATFORMS)("an open-web run on %s", (platform) => {
  const spec = specFor("research", platform);

  it("gets the page tool and search, never the agent's own web tool", () => {
    const { argv, expectation } = build(spec, platform);
    expect(toolsForProfile(spec)).toEqual({
      tools: ["Read", "Glob", "Grep", "Write", "Edit", "WebSearch"],
      allowed: ["Read(./**)", "Edit(./**)", "WebSearch", "mcp__learn-rig-web__read_page"],
    });
    expect(argv[argv.indexOf("--tools") + 1]).not.toContain("WebFetch");
    expect(flagValues(argv, "--allowedTools").join(" ")).not.toContain("WebFetch");
    expect(flagValues(argv, "--disallowedTools")).toContain("WebFetch");
    expect(expectation.pageTool).toBe(true);
    expect([...expectation.mcpServerIds]).toEqual([]);
  });

  it("keeps the token in mcp.json only, and out of the description", () => {
    const { files, argv, env, stdin } = build(spec, platform);
    expect(JSON.parse(files[RUN_FILES.mcp] ?? "")).toEqual({
      mcpServers: {
        "learn-rig-web": {
          type: "http",
          url: PAGE_TOOL.url,
          headers: { Authorization: `Bearer ${PAGE_TOOL.token}` },
        },
      },
    });
    const { [RUN_FILES.mcp]: _mcp, ...otherFiles } = files;
    expect(JSON.stringify([argv, env, stdin, otherFiles])).not.toContain(PAGE_TOOL.token);

    const { pageTool: _pageTool, ...notRunning } = spec;
    for (const described of [spec, notRunning]) {
      const text = JSON.stringify(describeInvocation(described, INFO, platform));
      expect(text).not.toContain(PAGE_TOOL.token);
      expect(text).not.toContain(PAGE_TOOL.url);
      expect(text).toContain("http://127.0.0.1:<port>/mcp");
      expect(text).toContain("<redacted>");
    }
  });

  it("reaches the page tool without the user's proxy; other runs keep their settings", () => {
    const parent = { HTTPS_PROXY: "http://proxy", NO_PROXY: "corp.example" };
    expect(build(spec, platform, parent).env.NO_PROXY).toBe("corp.example,127.0.0.1");
    expect(build(specFor("author", platform), platform, parent).env).toEqual(parent);
  });
});

describe("mcp.json", () => {
  it("holds the registry's servers with their secrets, outside argv", () => {
    const spec: AgentRunSpec = {
      ...specFor("author", "posix"),
      profile: {
        ...specFor("author", "posix").profile,
        mcpServers: [
          {
            transport: "stdio",
            id: "docs-source",
            command: "docs-mcp",
            args: ["a"],
            env: { T: SECRET },
          },
          {
            transport: "http",
            id: "remote",
            url: "https://mcp.example.com/x",
            headers: { Authorization: SECRET },
          },
        ],
      },
    };
    const { files, argv } = build(spec, "posix");
    expect(JSON.parse(files[RUN_FILES.mcp] ?? "")).toEqual({
      mcpServers: {
        "docs-source": { type: "stdio", command: "docs-mcp", args: ["a"], env: { T: SECRET } },
        remote: {
          type: "http",
          url: "https://mcp.example.com/x",
          headers: { Authorization: SECRET },
        },
      },
    });
    expect(argv.join(" ")).not.toContain(SECRET);

    const description = describeInvocation(spec, INFO, "posix", { PATH: "/bin", SECRET_VAR: "x" });
    const text = JSON.stringify(description);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(PROMPT);
    expect(
      JSON.parse(description.files[RUN_FILES.mcp] ?? "").mcpServers["docs-source"].env,
    ).toEqual({
      T: "<redacted>",
    });
    expect(description.stdin).toBe(`<stdin: ${PROMPT.length} bytes>`);
    expect(description.files[RUN_FILES.instructions]).toMatch(/^<file: \d+ bytes>$/);
    expect(description.envKeys).toEqual(["PATH"]);
    expect(description.argv).toContain("<RUNDIR>/mcp.json");
  });
});

describe("environment", () => {
  it("passes only the allowlist", () => {
    const { env } = build(specFor("quiz", "posix"), "posix", {
      PATH: "/bin",
      CLAUDECODE: "1",
      ANTHROPIC_API_KEY: "k",
    });
    expect(env).toEqual({ PATH: "/bin" });
  });
});

describe("checkArgvLength", () => {
  const schemaArgv = (size: number) => ["--print", "--json-schema", "x".repeat(size)];

  it("refuses a 40,000-character schema on win32", () => {
    const error = checkArgvLength("claude.exe", "native", schemaArgv(40_000), "win32");
    expect(error?.code).toBe("argv_too_long");
    expect(error?.message).toMatch(
      /limit of 32000; the biggest argument is the --json-schema value \(40000 characters\)/,
    );
    expect(error?.retryable).toBe(false);
  });

  it("refuses a 9,000-character schema through a cmd shim", () => {
    expect(checkArgvLength("claude.cmd", "cmd-shim", schemaArgv(9_000), "win32")?.code).toBe(
      "argv_too_long",
    );
    expect(checkArgvLength("claude.exe", "native", schemaArgv(9_000), "win32")).toBeNull();
  });

  it("allows both on POSIX", () => {
    expect(checkArgvLength("claude", "native", schemaArgv(40_000), "posix")).toBeNull();
    expect(checkArgvLength("claude", "native", schemaArgv(ARGV_LIMITS.posix), "posix")?.code).toBe(
      "argv_too_long",
    );
  });

  it("counts cmd metacharacters as escaped", () => {
    const quotes = `"${'"'.repeat(3_000)}"`;
    expect(
      checkArgvLength("claude.cmd", "cmd-shim", ["--json-schema", quotes], "win32"),
    ).not.toBeNull();
    expect(checkArgvLength("claude.exe", "native", ["--json-schema", quotes], "win32")).toBeNull();
  });

  it("allows every representative op on every platform", () => {
    for (const platform of PLATFORMS) {
      for (const op of OPS) {
        const { argv, executable } = build(specFor(op, platform), platform);
        expect(checkArgvLength(executable, "cmd-shim", argv, platform)).toBeNull();
      }
    }
  });
});

it.each(PLATFORMS)("grants no web tools for provided pages on %s", (platform) => {
  const spec = specFor("author", platform);
  const { argv } = build(
    {
      ...spec,
      profile: {
        ...spec.profile,
        web: { open: false, fetchDomains: [], search: false, deniedDomains: ["blocked.example"] },
      },
    },
    platform,
  );
  expect(argv.join(" ")).not.toMatch(/WebFetch|WebSearch/);
  expect(flagValues(argv, "--tools")).toMatchInlineSnapshot(`
   [
     "Read,Glob,Grep,Write,Edit",
   ]
 `);
});

it.each([40, 60])("explains Windows command limits for 100 sites of length %i", (length) => {
  const spec = specFor("author", "win32");
  const fetchDomains = Array.from(
    { length: 100 },
    (_, i) => `${String(i).padStart(length - 4, "a")}.org`,
  );
  const { argv } = build(
    { ...spec, profile: { ...spec.profile, web: { ...spec.profile.web, fetchDomains } } },
    "win32",
  );
  expect(checkArgvLength("claude.exe", "native", argv, "win32")).toBeNull();
  const problem = checkArgvLength("claude.cmd", "cmd-shim", argv, "win32");
  if (length === 40) expect(problem).toBeNull();
  else
    expect(problem).toMatchObject({
      code: "argv_too_long",
      message: expect.stringMatching(/computer's command line.*rig plan edit.*--block-site/),
    });
});
