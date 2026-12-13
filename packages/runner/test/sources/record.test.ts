import { type SourceRecord, sha256 } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { normalizeSourceText, SOURCE_NORMALIZATION_VERSION } from "../../src/sources/normalize.js";
import { readMatches, recordSources, type SourceReaders } from "../../src/sources/record.js";
import type { ObservedRead, ProposedSourceRecord, ReadResult } from "../../src/sources/types.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const HEAD_RECORD: SourceRecord = {
  id: "s1",
  via: { type: "web", tool: "WebFetch", url: "https://docs.example.com/vpc" },
  fetchedAt: "2026-01-01T00:00:00.000Z",
  hash: `sha256:${"a".repeat(64)}`,
};

function fakeReaders(texts: Record<string, ReadResult> = {}) {
  const calls: string[] = [];
  const answer = (key: string): Promise<ReadResult> => {
    calls.push(key);
    return Promise.resolve(texts[key] ?? { text: `text of ${key}` });
  };
  const readers: SourceReaders = {
    local: (source, path) => answer(`local:${source}:${path}`),
    web: (url) => answer(`web:${url}`),
    mcp: (source, tool, args) => answer(`mcp:${source}:${tool}:${JSON.stringify(args)}`),
  };
  return { readers, calls };
}

const run = (
  proposed: Record<string, ProposedSourceRecord[]>,
  observed: ObservedRead[],
  readers = fakeReaders().readers,
  head = new Map<string, SourceRecord[]>([["vpc-basics", [HEAD_RECORD]]]),
) => recordSources({ taskId: "t1", proposed, observed, head, readers, clock: () => NOW });

describe("recordSources", () => {
  it("records a matched read with the runner's own hash and read time", async () => {
    const { readers, calls } = fakeReaders({ "local:notes:aws/vpc.md": { text: "A  VPC\r\n" } });
    const result = await run(
      {
        "vpc-basics": [
          {
            id: "s2",
            via: { type: "local", source: "notes", path: "./aws/vpc.md" },
            section: "Intro",
          },
        ],
      },
      [{ kind: "local", sourceId: "notes", path: "aws/vpc.md" }],
      readers,
    );
    const hash = await sha256(normalizeSourceText("A VPC\n"));
    expect(result.records["vpc-basics"]).toEqual([
      {
        id: "s2",
        via: { type: "local", source: "notes", path: "aws/vpc.md" },
        section: "Intro",
        fetchedAt: NOW.toISOString(),
        hash,
      },
    ]);
    expect(calls).toEqual(["local:notes:aws/vpc.md"]);
    expect(result.recordedSourceIds.get("vpc-basics")).toEqual(new Set(["s2"]));
    expect(result.diagnostics).toEqual([]);
    expect(result.events).toEqual([
      {
        type: "source_recorded",
        taskId: "t1",
        node: "vpc-basics",
        recordId: "s2",
        via: { type: "local", source: "notes", path: "aws/vpc.md" },
        hash,
        normalization: SOURCE_NORMALIZATION_VERSION,
      },
    ]);
  });

  it("an unmatched record is source.unrecorded and never read", async () => {
    const { readers, calls } = fakeReaders();
    const result = await run(
      {
        "vpc-basics": [
          {
            id: "s2",
            via: { type: "web", tool: "WebFetch", url: "https://docs.example.com/other" },
          },
        ],
      },
      [{ kind: "web", url: "https://docs.example.com/vpc" }],
      readers,
    );
    expect(calls).toEqual([]);
    expect(result.records["vpc-basics"]).toEqual([]);
    expect(result.diagnostics).toMatchObject([
      {
        severity: "error",
        code: "source.unrecorded",
        file: "nodes/vpc-basics/sources.yaml",
        field: "records[0]",
      },
    ]);
    expect(result.events).toMatchObject([{ type: "source_unrecorded", recordId: "s2" }]);
  });

  it("carries over a HEAD record with the same id and via, without reading it", async () => {
    const { readers, calls } = fakeReaders();
    const result = await run(
      {
        "vpc-basics": [
          {
            id: "s1",
            via: { type: "web", tool: "WebFetch", url: "https://docs.example.com/vpc#top" },
          },
        ],
      },
      [],
      readers,
    );
    expect(result.records["vpc-basics"]).toEqual([HEAD_RECORD]);
    expect(result.recordedSourceIds.get("vpc-basics")).toEqual(new Set(["s1"]));
    expect(calls).toEqual([]);
    expect(result.events).toEqual([]);
  });

  it("a HEAD id with a different via is treated as new", async () => {
    const result = await run(
      {
        "vpc-basics": [
          { id: "s1", via: { type: "web", tool: "WebFetch", url: "https://docs.example.com/new" } },
        ],
      },
      [{ kind: "web", url: "https://docs.example.com/new" }],
    );
    expect(result.records["vpc-basics"]?.[0]).toMatchObject({
      id: "s1",
      fetchedAt: NOW.toISOString(),
    });
    expect(result.records["vpc-basics"]?.[0]?.hash).not.toBe(HEAD_RECORD.hash);
  });

  it("a read problem is source.unreadable with the reason", async () => {
    const { readers } = fakeReaders({
      'mcp:wiki:get:{"page":"VPC"}': {
        problem: { code: "not_read_only", message: "get is not read-only" },
      },
    });
    const result = await run(
      {
        "vpc-basics": [
          { id: "s3", via: { type: "mcp", source: "wiki", tool: "get", args: { page: "VPC" } } },
        ],
      },
      [{ kind: "mcp", sourceId: "wiki", tool: "get", args: { page: "VPC" } }],
      readers,
    );
    expect(result.diagnostics).toMatchObject([{ code: "source.unreadable" }]);
    expect(result.diagnostics[0]?.message).toContain("not_read_only");
    expect(result.events).toMatchObject([{ type: "source_unrecorded", recordId: "s3" }]);
  });

  it("reads a source once even when several records name it", async () => {
    const { readers, calls } = fakeReaders();
    const via = { type: "web", tool: "WebFetch", url: "https://docs.example.com/x" } as const;
    const result = await run(
      {
        "vpc-basics": [{ id: "a", via }],
        "subnets-and-routing": [{ id: "b", via: { ...via, tool: "Fetch" } }],
      },
      [{ kind: "web", url: "https://docs.example.com/x" }],
      readers,
    );
    expect(calls).toHaveLength(1);
    expect(result.records["subnets-and-routing"]?.[0]?.hash).toBe(
      result.records["vpc-basics"]?.[0]?.hash,
    );
  });

  it("a node with no proposals has no records", async () => {
    const result = await run({ "vpc-basics": [] }, []);
    expect(result.records).toEqual({ "vpc-basics": [] });
    expect(result.recordedSourceIds.get("vpc-basics")).toEqual(new Set());
  });
});

describe("readMatches", () => {
  it.each([
    [
      { type: "local", source: "n", path: "a\\b.md" },
      { kind: "local", sourceId: "n", path: "a/b.md" },
      true,
    ],
    [
      { type: "local", source: "n", path: "a/b.md" },
      { kind: "local", sourceId: "m", path: "a/b.md" },
      false,
    ],
    [
      { type: "web", tool: "t", url: "https://x.com/a#f" },
      { kind: "web", url: "https://x.com/a" },
      true,
    ],
    [
      { type: "web", tool: "t", url: "https://x.com/a" },
      { kind: "web", url: "https://x.com/b" },
      false,
    ],
    [
      { type: "mcp", source: "w", tool: "g", args: { b: 1, a: [1, 2] } },
      { kind: "mcp", sourceId: "w", tool: "g", args: { a: [1, 2], b: 1 } },
      true,
    ],
    [
      { type: "mcp", source: "w", tool: "g", args: { a: 1 } },
      { kind: "mcp", sourceId: "w", tool: "g", args: { a: 2 } },
      false,
    ],
    [
      { type: "mcp", source: "w", tool: "g", args: {} },
      { kind: "mcp", sourceId: "w", tool: "g", args: undefined },
      true,
    ],
    [
      { type: "mcp", source: "w", tool: "g", args: {} },
      { kind: "mcp", sourceId: "w", tool: "h", args: {} },
      false,
    ],
    [
      { type: "web", tool: "t", url: "https://x.com/a" },
      { kind: "local", sourceId: "n", path: "a" },
      false,
    ],
  ] as const)("%j vs %j → %s", (via, read, expected) => {
    expect(readMatches(via as never, read as ObservedRead)).toBe(expected);
  });
});
