import { describe, expect, it } from "vitest";
import type { AgentEvent, AgentSandboxProfile, AgentToolRef } from "../../src/agent/types.js";
import {
  normalizeSourcePath,
  normalizeSourceUrl,
  observeReads,
} from "../../src/sources/observe.js";

const posixProfile: AgentSandboxProfile = {
  workspace: "/work/rig",
  files: { read: true, write: true },
  localSources: [
    { id: "notes", root: "/data/notes" },
    { id: "deep", root: "/data/notes/deep" },
  ],
  web: { fetchDomains: ["docs.example.com"], search: true, open: false },
  mcpServers: [],
};

const winProfile: AgentSandboxProfile = {
  ...posixProfile,
  workspace: "C:\\work\\rig",
  localSources: [{ id: "notes", root: "C:\\Data\\Notes" }],
};

let seq = 0;
function call(id: string, tool: AgentToolRef, input: unknown = {}): AgentEvent {
  seq += 1;
  return { type: "tool_call", seq, id, tool, input };
}
function result(id: string, options: { isError?: boolean; denied?: boolean } = {}): AgentEvent {
  seq += 1;
  return {
    type: "tool_result",
    seq,
    id,
    isError: options.isError ?? false,
    denied: options.denied ?? false,
    content: "whatever the agent saw",
  };
}

describe("observeReads", () => {
  it("maps a local read under a source root to a relative path", () => {
    const { reads } = observeReads(
      [call("1", { kind: "file_read", path: "/data/notes/aws/vpc.md" }), result("1")],
      posixProfile,
      "posix",
    );
    expect(reads).toEqual([{ kind: "local", sourceId: "notes", path: "aws/vpc.md" }]);
  });

  it("maps a Windows path, case-insensitively, with forward slashes", () => {
    const { reads } = observeReads(
      [call("1", { kind: "file_read", path: "c:\\data\\notes\\aws\\VPC.md" }), result("1")],
      winProfile,
      "win32",
    );
    expect(reads).toEqual([{ kind: "local", sourceId: "notes", path: "aws/VPC.md" }]);
  });

  it("picks the most specific root when roots nest", () => {
    const { reads } = observeReads(
      [call("1", { kind: "file_read", path: "/data/notes/deep/x.md" }), result("1")],
      posixProfile,
      "posix",
    );
    expect(reads).toEqual([{ kind: "local", sourceId: "deep", path: "x.md" }]);
  });

  it("a page read through the page tool counts; a refused one doesn't", () => {
    const open: AgentSandboxProfile = {
      ...posixProfile,
      localSources: [],
      web: { fetchDomains: [], search: true, open: true },
    };
    const { reads } = observeReads(
      [
        call("1", { kind: "web_fetch", url: "https://docs.example.com/x#part" }),
        result("1"),
        call("2", { kind: "web_fetch", url: "https://printer.local/" }),
        result("2", { isError: true }),
      ],
      open,
      "posix",
    );
    expect(reads).toEqual([{ kind: "web", url: "https://docs.example.com/x" }]);
  });

  it("does not observe denied or failed reads", () => {
    const events = [
      call("1", { kind: "file_read", path: "/data/notes/a.md" }),
      result("1", { denied: true }),
      call("2", { kind: "file_read", path: "/data/notes/b.md" }),
      result("2", { isError: true }),
      call("3", { kind: "web_fetch", url: "https://docs.example.com/x" }),
      result("3"),
      {
        type: "done",
        seq: 99,
        ok: true,
        durationMs: 1,
        denials: [{ toolCallId: "3", tool: { kind: "web_fetch" } }],
      } satisfies AgentEvent,
    ];
    const observed = observeReads(events, posixProfile, "posix");
    expect(observed.reads).toEqual([]);
    expect(observed.ignored).toEqual([]);
  });

  it("does not observe a call without a result", () => {
    const { reads } = observeReads(
      [call("1", { kind: "file_read", path: "/data/notes/a.md" })],
      posixProfile,
      "posix",
    );
    expect(reads).toEqual([]);
  });

  it("ignores workspace reads, reads elsewhere and searches", () => {
    const observed = observeReads(
      [
        call("1", { kind: "file_read", path: "/work/rig/nodes/a/L0.md" }),
        result("1"),
        call("2", { kind: "file_read", path: "/etc/hosts" }),
        result("2"),
        call("3", { kind: "web_search", query: "vpc" }),
        result("3"),
        call("4", { kind: "other", name: "Thinking" }),
        result("4"),
        call("5", { kind: "file_read" }),
        result("5"),
        call("6", { kind: "file_read", path: "relative/path.md" }),
        result("6"),
        call("7", { kind: "file_write", path: "/data/notes/a.md" }),
        result("7"),
      ],
      posixProfile,
      "posix",
    );
    expect(observed.reads).toEqual([]);
    expect(observed.ignored.map((i) => [i.toolCallId, i.reason])).toEqual([
      ["1", "workspace"],
      ["2", "outside_sources"],
      ["3", "not_a_source"],
      ["4", "not_a_source"],
      ["5", "no_target"],
      ["6", "no_target"],
      ["7", "not_a_source"],
    ]);
  });

  it("keeps https fetches without their fragment and ignores the rest", () => {
    const observed = observeReads(
      [
        call("1", { kind: "web_fetch", url: "https://docs.example.com/a?b=1#part" }),
        result("1"),
        call("2", { kind: "web_fetch", url: "http://docs.example.com/a" }),
        result("2"),
        call("3", { kind: "web_fetch" }),
        result("3"),
      ],
      posixProfile,
      "posix",
    );
    expect(observed.reads).toEqual([{ kind: "web", url: "https://docs.example.com/a?b=1" }]);
    expect(observed.ignored.map((i) => i.reason)).toEqual(["not_https", "not_https"]);
  });

  it("keeps an MCP call with its input as args", () => {
    const { reads } = observeReads(
      [call("1", { kind: "mcp", server: "wiki", tool: "get_page" }, { page: "VPC" }), result("1")],
      posixProfile,
      "posix",
    );
    expect(reads).toEqual([
      { kind: "mcp", sourceId: "wiki", tool: "get_page", args: { page: "VPC" } },
    ]);
  });

  it("keeps results in result order", () => {
    const { reads } = observeReads(
      [
        call("a", { kind: "web_fetch", url: "https://docs.example.com/1" }),
        call("b", { kind: "web_fetch", url: "https://docs.example.com/2" }),
        result("b"),
        result("a"),
      ],
      posixProfile,
      "posix",
    );
    expect(reads.map((r) => (r.kind === "web" ? r.url : ""))).toEqual([
      "https://docs.example.com/2",
      "https://docs.example.com/1",
    ]);
  });
});

describe("normalizers", () => {
  it.each([
    ["./a/b.md", "a/b.md"],
    ["a\\b\\c.md", "a/b/c.md"],
    ["a/./b/../c.md", "a/c.md"],
  ])("normalizeSourcePath(%j) = %j", (input, expected) => {
    expect(normalizeSourcePath(input)).toBe(expected);
  });

  it.each([
    ["https://Docs.Example.com/a#x", "https://docs.example.com/a"],
    ["http://docs.example.com/a", undefined],
    ["https://user:pw@docs.example.com/a", undefined],
    ["not a url", undefined],
  ])("normalizeSourceUrl(%j) = %j", (input, expected) => {
    expect(normalizeSourceUrl(input)).toBe(expected);
  });
});

it("counts only successful provided file reads", () => {
  const path = "context/pages/01.md";
  const events = [
    call("a", { kind: "file_read", path }),
    result("a"),
    call("b", { kind: "file_read", path }),
    result("b", { isError: true }),
    call("c", { kind: "file_read", path }),
    result("c", { denied: true }),
    call("d", { kind: "file_read", path: "task.md" }),
    result("d"),
  ];
  expect(
    observeReads(events, posixProfile, "posix", new Map([[path, "https://example.org/"]])).reads,
  ).toEqual([{ kind: "web", url: "https://example.org/" }]);
});
