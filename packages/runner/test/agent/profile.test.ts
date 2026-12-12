import { describe, expect, it } from "vitest";
import {
  isNoToolsProfile,
  NO_TOOLS,
  validateProfile,
  validateRunSpec,
} from "../../src/agent/profile.js";
import {
  type AgentPlatform,
  type AgentSandboxProfileInput,
  isAbsoluteFor,
  isSameOrInside,
  toAgentPlatform,
} from "../../src/agent/types.js";

const ROOTS: Record<AgentPlatform, { ws: string; src: string; other: string }> = {
  win32: { ws: "C:\\stage\\job-1", src: "D:\\notes", other: "C:\\library" },
  posix: { ws: "/stage/job-1", src: "/srv/notes", other: "/library" },
};

function fullProfile(platform: AgentPlatform): AgentSandboxProfileInput {
  const r = ROOTS[platform];
  return {
    workspace: r.ws,
    files: { read: true, write: true },
    localSources: [{ id: "notes", root: r.src }],
    web: { fetchDomains: ["docs.example.com", "example.org"], search: true },
    mcpServers: [
      {
        transport: "stdio",
        id: "docs-source",
        command: "docs-mcp",
        args: ["--x"],
        env: { K: "v" },
      },
      { transport: "http", id: "local-http", url: "http://127.0.0.1:3000/mcp" },
    ],
  };
}

describe.each<AgentPlatform>(["win32", "posix"])("validateProfile on %s", (platform) => {
  const r = ROOTS[platform];
  const base = () => fullProfile(platform);

  it("accepts a full profile", () => {
    expect(validateProfile(base(), platform)).toEqual([]);
  });

  it("accepts the no-tools profile", () => {
    const profile = NO_TOOLS(r.ws);
    expect(validateProfile(profile, platform)).toEqual([]);
    expect(isNoToolsProfile(profile)).toBe(true);
    expect(isNoToolsProfile({ ...profile, web: { fetchDomains: [], search: true } })).toBe(false);
  });

  it("fills defaults for omitted lists", () => {
    expect(
      validateProfile({ workspace: r.ws, files: { read: false, write: false }, web: {} }, platform),
    ).toEqual([]);
  });

  const cases: [string, (p: AgentSandboxProfileInput) => AgentSandboxProfileInput, RegExp][] = [
    [
      "a relative workspace",
      (p) => ({ ...p, workspace: "stage" }),
      /^workspace: must be an absolute/,
    ],
    [
      "a non-normalized workspace",
      (p) => ({ ...p, workspace: `${r.ws}${platform === "win32" ? "\\..\\x" : "/../x"}` }),
      /^workspace:/,
    ],
    [
      "a trailing separator",
      (p) => ({ ...p, workspace: `${r.ws}${platform === "win32" ? "\\" : "/"}` }),
      /^workspace:/,
    ],
    [
      "a local root inside the workspace",
      (p) => ({
        ...p,
        localSources: [{ id: "notes", root: `${r.ws}${platform === "win32" ? "\\sub" : "/sub"}` }],
      }),
      /must not be or lie inside the workspace/,
    ],
    [
      "the workspace inside a local root",
      (p) => ({
        ...p,
        localSources: [{ id: "notes", root: platform === "win32" ? "C:\\stage" : "/stage" }],
      }),
      /workspace must not lie inside local source `notes`/,
    ],
    [
      "a local root equal to the workspace",
      (p) => ({ ...p, localSources: [{ id: "notes", root: r.ws }] }),
      /must not be or lie inside the workspace/,
    ],
    [
      "a relative local root",
      (p) => ({ ...p, localSources: [{ id: "notes", root: "notes" }] }),
      /^localSources\.0\.root:/,
    ],
    [
      "duplicate source ids",
      (p) => ({
        ...p,
        localSources: [
          { id: "notes", root: r.src },
          { id: "notes", root: r.other },
        ],
      }),
      /^localSources: duplicate `notes`/,
    ],
    [
      "duplicate MCP ids",
      (p) => ({
        ...p,
        mcpServers: [
          { transport: "stdio", id: "a", command: "x" },
          { transport: "http", id: "a", url: "https://mcp.example.com" },
        ],
      }),
      /^mcpServers: duplicate `a`/,
    ],
    [
      "duplicate domains",
      (p) => ({ ...p, web: { fetchDomains: ["example.com", "example.com"], search: false } }),
      /^web\.fetchDomains: duplicate `example.com`/,
    ],
    [
      "a domain with a scheme",
      (p) => ({ ...p, web: { fetchDomains: ["https://example.com"], search: false } }),
      /^web\.fetchDomains\.0:/,
    ],
    [
      "an http MCP url to a remote host",
      (p) => ({
        ...p,
        mcpServers: [{ transport: "http", id: "a", url: "http://example.com/mcp" }],
      }),
      /^mcpServers\.0\.url:/,
    ],
    [
      "an MCP url with user info",
      (p) => ({
        ...p,
        mcpServers: [{ transport: "http", id: "a", url: "https://u:p@example.com" }],
      }),
      /^mcpServers\.0\.url:/,
    ],
    [
      "an MCP command that looks like a flag",
      (p) => ({ ...p, mcpServers: [{ transport: "stdio", id: "a", command: "-rf" }] }),
      /^mcpServers\.0\.command:/,
    ],
    [
      "an MCP command with a relative path",
      (p) => ({ ...p, mcpServers: [{ transport: "stdio", id: "a", command: "bin/server" }] }),
      /^mcpServers\.0\.command:/,
    ],
    [
      "an extra capability key",
      (p) => ({ ...p, shell: true }) as AgentSandboxProfileInput,
      /shell/,
    ],
    [
      "an extra key in files",
      (p) =>
        ({ ...p, files: { read: true, write: true, execute: true } }) as AgentSandboxProfileInput,
      /execute/,
    ],
    [
      "a bad source id",
      (p) => ({ ...p, localSources: [{ id: "Bad Id", root: r.src }] }),
      /^localSources\.0\.id:/,
    ],
  ];

  it.each(cases)("refuses %s", (_name, change, expected) => {
    const problems = validateProfile(change(base()), platform);
    expect(
      problems.some((problem) => expected.test(problem)),
      problems.join("\n"),
    ).toBe(true);
  });

  it("accepts http://localhost and https MCP urls", () => {
    for (const url of ["http://localhost:8080/mcp", "https://mcp.example.com/x"]) {
      expect(
        validateProfile({ ...base(), mcpServers: [{ transport: "http", id: "a", url }] }, platform),
      ).toEqual([]);
    }
  });

  it("accepts absolute MCP commands", () => {
    const command = platform === "win32" ? "C:\\tools\\mcp.exe" : "/usr/local/bin/mcp";
    expect(
      validateProfile(
        { ...base(), mcpServers: [{ transport: "stdio", id: "a", command }] },
        platform,
      ),
    ).toEqual([]);
  });

  it("refuses something that is not an object", () => {
    expect(validateProfile(null, platform).length).toBeGreaterThan(0);
  });
});

describe("win32-only path rules", () => {
  it("refuses UNC workspaces", () => {
    expect(validateProfile(NO_TOOLS("\\\\server\\share\\stage"), "win32")).toEqual([
      "workspace: must be a drive-letter path, not a UNC path",
    ]);
  });

  it("compares local roots with the workspace case-insensitively", () => {
    const profile = {
      ...NO_TOOLS("C:\\Stage\\Job"),
      localSources: [{ id: "a", root: "c:\\stage\\job" }],
    };
    expect(validateProfile(profile, "win32")).toHaveLength(1);
    expect(
      validateProfile(
        { ...profile, workspace: "/Stage/Job", localSources: [{ id: "a", root: "/stage/job" }] },
        "posix",
      ),
    ).toEqual([]);
  });

  it("refuses forward-slash Windows paths and POSIX paths", () => {
    expect(validateProfile(NO_TOOLS("C:/stage"), "win32")).toHaveLength(1);
    expect(validateProfile(NO_TOOLS("/stage"), "win32")).toHaveLength(1);
    expect(validateProfile(NO_TOOLS("C:\\stage"), "posix")).toHaveLength(1);
  });
});

describe("path helpers", () => {
  it("isAbsoluteFor handles roots and NUL", () => {
    expect(isAbsoluteFor("win32", "C:\\")).toBe(true);
    expect(isAbsoluteFor("posix", "/")).toBe(true);
    expect(isAbsoluteFor("posix", "/a\0b")).toBe(false);
    expect(isAbsoluteFor("posix", "//a")).toBe(false);
  });

  it("isSameOrInside does not match sibling prefixes", () => {
    expect(isSameOrInside("posix", "/stage-2", "/stage")).toBe(false);
    expect(isSameOrInside("posix", "/stage/x", "/stage")).toBe(true);
    expect(isSameOrInside("posix", "/x", "/")).toBe(true);
    expect(isSameOrInside("win32", "C:\\X", "C:\\")).toBe(true);
  });

  it("toAgentPlatform maps every non-Windows OS to posix", () => {
    expect(toAgentPlatform("win32")).toBe("win32");
    expect(toAgentPlatform("linux")).toBe("posix");
    expect(toAgentPlatform("darwin")).toBe("posix");
  });
});

describe("validateRunSpec", () => {
  const spec = {
    op: "author",
    opVersion: "1.0.0",
    prompt: "write the word ok to out.txt",
    profile: NO_TOOLS("/stage"),
    maxBudgetUsd: 0.5,
  };

  it("accepts a minimal spec and fills profile defaults", () => {
    const result = validateRunSpec(spec, "posix");
    expect(result.ok).toBe(true);
  });

  it("prefixes profile path problems", () => {
    const result = validateRunSpec({ ...spec, profile: NO_TOOLS("stage") }, "posix");
    expect(result).toEqual({
      ok: false,
      problems: ["profile.workspace: must be an absolute, normalized POSIX path"],
    });
  });

  it("reports schema problems with their path", () => {
    const result = validateRunSpec({ ...spec, maxBudgetUsd: 0 }, "posix");
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems[0]).toMatch(/^maxBudgetUsd:/);
  });
});
