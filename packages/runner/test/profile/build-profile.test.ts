import type { SourcePolicy } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import { describe, expect, it } from "vitest";
import { NO_TOOLS } from "../../src/agent/profile.js";
import type { AgentPlatform } from "../../src/agent/types.js";
import { assessOp } from "../../src/ops/assess.js";
import { authorOp } from "../../src/ops/author.js";
import { refreshOp } from "../../src/ops/refresh.js";
import { NO_TOOL_CAPABILITIES, type OpCapabilities } from "../../src/ops/types.js";
import {
  buildSandboxProfile,
  ProfileBuildError,
  type ProfileResult,
  sandboxPolicy,
} from "../../src/profile/build-profile.js";
import {
  OPS,
  type OpCase,
  PLACEHOLDER,
  SECRET,
  specFor,
} from "../adapters/claude-code/profiles.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";

const AT = "2026-12-12T00:00:00.000Z";
const RW: OpCapabilities = {
  files: { read: true, write: true },
  sources: true,
  webSearch: true,
  openWeb: false,
};
const OPEN: OpCapabilities = { ...RW, sources: false, webSearch: false, openWeb: true };

function policy(partial: Partial<SourcePolicy> = {}): SourcePolicy {
  return { mcp: [], local: [], web: { domains: [], search: false }, ...partial };
}

function registryFor(platform: AgentPlatform): SourceRegistry {
  return {
    notes: { type: "local", root: PLACEHOLDER[platform].source, addedAt: AT },
    "docs-source": {
      type: "mcp",
      server: {
        transport: "stdio",
        id: "docs-source",
        command: "docs-mcp",
        args: ["--port", "0"],
        env: { DOCS_TOKEN: SECRET },
      },
      readTools: [],
      addedAt: AT,
    },
    unused: {
      type: "mcp",
      server: { transport: "http", id: "unused", url: "https://mcp.example.com", headers: {} },
      readTools: [],
      addedAt: AT,
    },
  };
}

function profileOf(result: ProfileResult) {
  if (!("profile" in result)) {
    throw new Error(`problems: ${JSON.stringify(result.problems)}`);
  }
  return result.profile;
}

/** The FEAT-003 representative ops as capabilities plus a rig policy. */
function inputsFor(op: OpCase): { capabilities: OpCapabilities; policy: SourcePolicy } {
  switch (op) {
    case "new":
    case "revise":
      return {
        capabilities: RW,
        policy: policy({ web: { domains: ["docs.example.com"], search: true } }),
      };
    case "author":
    case "assess":
    case "refresh":
      return {
        capabilities: { ...RW, webSearch: op !== "refresh" },
        policy: policy({
          local: ["notes"],
          mcp: ["docs-source"],
          web: { domains: ["docs.example.com", "example.org"], search: true },
        }),
      };
    case "quiz":
    case "grade":
      return { capabilities: NO_TOOL_CAPABILITIES, policy: policy({ local: ["notes"] }) };
    case "research":
      return { capabilities: OPEN, policy: policy({ local: ["notes"], mcp: ["docs-source"] }) };
    case "research-notes":
      return {
        capabilities: { ...RW, webSearch: false },
        policy: policy({ local: ["notes"], mcp: ["docs-source"] }),
      };
  }
}

describe("buildSandboxProfile", () => {
  for (const platform of ["win32", "posix"] as const) {
    it.each(OPS)(`equals FEAT-003's hand-built profile for %s (${platform})`, (op) => {
      const { capabilities, policy: p } = inputsFor(op);
      const built = buildSandboxProfile(
        capabilities,
        p,
        registryFor(platform),
        PLACEHOLDER[platform].workspace,
        platform,
      );
      expect(profileOf(built)).toEqual(specFor(op, platform).profile);
    });
  }

  it("no-tools capabilities give exactly NO_TOOLS, whatever the policy says", () => {
    const built = buildSandboxProfile(
      NO_TOOL_CAPABILITIES,
      policy({
        local: ["notes"],
        mcp: ["docs-source"],
        web: { domains: ["a.example.com"], search: true },
      }),
      registryFor("posix"),
      "/stage",
      "posix",
    );
    expect(profileOf(built)).toEqual(NO_TOOLS("/stage"));
  });

  it("reads reach only the workspace and the registered folders the policy names", () => {
    const profile = profileOf(
      buildSandboxProfile(
        RW,
        policy({ local: ["notes"] }),
        registryFor("posix"),
        "/stage",
        "posix",
      ),
    );
    expect(profile.workspace).toBe("/stage");
    expect(profile.localSources).toEqual([{ id: "notes", root: "/sources/notes" }]);
  });

  it("fetches go only to the policy's domains, and never without the sources capability", () => {
    const p = policy({ web: { domains: ["docs.example.com"], search: true } });
    expect(profileOf(buildSandboxProfile(RW, p, {}, "/s", "posix")).web).toEqual({
      fetchDomains: ["docs.example.com"],
      search: true,
      open: false,
    });
    const noSources = { ...RW, sources: false };
    expect(
      profileOf(buildSandboxProfile(noSources, p, {}, "/s", "posix")).web.fetchDomains,
    ).toEqual([]);
  });

  it("an open-web op gets none of the rig's or the user's sources, whatever the policy says", () => {
    const everything = policy({
      local: ["notes", "not-registered"],
      mcp: ["docs-source"],
      web: { domains: ["docs.example.com"], search: false },
    });
    const built = buildSandboxProfile(OPEN, everything, registryFor("posix"), "/s", "posix");
    expect(profileOf(built)).toEqual({
      workspace: "/s",
      files: { read: true, write: true },
      localSources: [],
      web: { fetchDomains: [], search: true, open: true },
      mcpServers: [],
    });
  });

  it("the open web together with sources is a mistake in the op", () => {
    expect(() =>
      buildSandboxProfile({ ...OPEN, sources: true }, policy(), {}, "/s", "posix"),
    ).toThrow(ProfileBuildError);
  });

  it("includes only the MCP servers the policy names", () => {
    const profile = profileOf(
      buildSandboxProfile(
        RW,
        policy({ mcp: ["docs-source"] }),
        registryFor("posix"),
        "/s",
        "posix",
      ),
    );
    expect(profile.mcpServers.map((server) => server.id)).toEqual(["docs-source"]);
  });

  it("a blocked site is denied on every run, and leaves the domains it covers", () => {
    const p = policy({
      web: { domains: ["example.org", "lab.example.org", "docs.example.com"], search: true },
    });
    const web = (capabilities: OpCapabilities, deniedDomains: string[]) =>
      profileOf(buildSandboxProfile(capabilities, p, {}, "/s", "posix", { deniedDomains })).web;
    expect(web(RW, ["lab.example.org", "lab.example.org"])).toEqual({
      fetchDomains: ["example.org", "docs.example.com"],
      search: true,
      open: false,
      deniedDomains: ["lab.example.org"],
    });
    expect(web(RW, ["example.org"]).fetchDomains).toEqual(["docs.example.com"]);
    expect(web(OPEN, ["example.org"]).deniedDomains).toEqual(["example.org"]);
    expect(web(RW, [])).not.toHaveProperty("deniedDomains");
  });

  it("a missing id is a source_missing problem that names the command to run", () => {
    const result = buildSandboxProfile(
      RW,
      policy({ local: ["coaching-notes"], mcp: ["api"] }),
      {},
      "/s",
      "posix",
    );
    expect("problems" in result && result.problems.map((p) => [p.code, p.id])).toEqual([
      ["source_missing", "coaching-notes"],
      ["source_missing", "api"],
    ]);
    const messages = "problems" in result ? result.problems.map((p) => p.message) : [];
    expect(messages[0]).toContain("rig sources add coaching-notes --local <folder>");
    expect(messages[1]).toContain("rig sources add api --mcp-command <program>");
  });

  it("a local id that names an mcp entry is a source_type_mismatch", () => {
    const result = buildSandboxProfile(
      RW,
      policy({ local: ["docs-source"] }),
      registryFor("posix"),
      "/s",
      "posix",
    );
    expect("problems" in result && result.problems[0]?.code).toBe("source_type_mismatch");
  });

  it("a source the op does not use is never checked", () => {
    const result = buildSandboxProfile(
      NO_TOOL_CAPABILITIES,
      policy({ local: ["missing"] }),
      {},
      "/s",
      "posix",
    );
    expect("profile" in result).toBe(true);
  });

  it("search on in the policy but off in the op stays off, and the reverse too", () => {
    const p = policy({ web: { domains: [], search: true } });
    expect(
      profileOf(buildSandboxProfile({ ...RW, webSearch: false }, p, {}, "/s", "posix")).web.search,
    ).toBe(false);
    expect(profileOf(buildSandboxProfile(RW, policy(), {}, "/s", "posix")).web.search).toBe(false);
  });

  it("throws (a runner bug) when the result is invalid, e.g. a relative workspace", () => {
    expect(() => buildSandboxProfile(RW, policy(), {}, "stage", "posix")).toThrow(/invalid/);
  });

  it("never grants anything that could run code: the profile has no such field", () => {
    const profile = profileOf(
      buildSandboxProfile(RW, policy({ local: ["notes"] }), registryFor("posix"), "/s", "posix"),
    );
    expect(Object.keys(profile).sort()).toEqual([
      "files",
      "localSources",
      "mcpServers",
      "web",
      "workspace",
    ]);
  });
});

it("isolates mixed courses even with search enabled", async () => {
  const rig = await rigFrom(fixtureFiles("aws-mini"));
  const full = policy({ mcp: ["docs-source"], web: { domains: ["example.org"], search: true } });
  for (const op of [authorOp, refreshOp, assessOp]) {
    const restricted = sandboxPolicy(op, rig, full);
    const profile = profileOf(
      buildSandboxProfile(op.capabilities, restricted, registryFor("posix"), "/stage", "posix"),
    );
    expect(profile.web).toMatchObject({ open: false, search: false, fetchDomains: [] });
    expect(profile.mcpServers.length).toBe(op.capabilities.sources ? 1 : 0);
  }
  const noPages = { ...rig, content: new Map() };
  expect(sandboxPolicy(authorOp, noPages, full).web).toMatchObject({ domains: [], search: false });
  expect(sandboxPolicy(authorOp, { ...noPages, research: undefined }, full)).toBe(full);
  expect(
    sandboxPolicy(
      authorOp,
      { ...rig, manifest: { ...rig.manifest, sourcePolicy: policy() } },
      full,
    ),
  ).toBe(full);
});
