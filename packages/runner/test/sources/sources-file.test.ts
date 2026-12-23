import type { PlannedSource } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  mergeSourceRecords,
  setPlannedSources,
  withPlannedIds,
} from "../../src/sources/sources-file.js";

it("replaces records in place and preserves neighboring records in a CRLF file", () => {
  const oldHash = `sha256:${"a".repeat(64)}`;
  const newHash = `sha256:${"b".repeat(64)}`;
  const previous = [
    "records:",
    "  - id: first # keep my comment",
    '    via: { type: local, source: notes, path: "first.md" }',
    "    fetchedAt: 2026-12-14T01:00:00Z",
    `    hash: ${oldHash}`,
    "  - id: second # keep this whole entry",
    '    via: { type: local, source: notes, path: "second.md" }',
    "    fetchedAt: 2026-12-14T01:00:00Z",
    `    hash: ${oldHash}`,
    "",
  ].join("\r\n");
  const via = { type: "local", source: "notes", path: "first.md" } as const;
  const fetchedAt = "2026-12-14T02:00:00Z";
  const records = [
    { id: "first", via, hash: newHash, fetchedAt, section: "First line\nSecond line" },
    { id: "third", via: { ...via, path: "third.md" }, hash: newHash, fetchedAt },
  ];
  const result = mergeSourceRecords(previous, records, new Set(["first"])) ?? "";
  expect(result).toContain("first # keep my comment");
  expect(result).toContain(previous.slice(previous.indexOf("  - id: second")));
  expect(result.replaceAll("\r\n", "")).not.toContain("\n");
  expect(parse(result)).toMatchObject({
    records: [records[0], { id: "second", hash: oldHash }, records[1]],
  });
});

const planned = (id: string, more: Partial<PlannedSource> = {}): PlannedSource => ({
  id,
  via: { type: "web", tool: "web", url: `https://www.example.org/${id}` },
  title: `About: ${id}`,
  mediaType: "text/html",
  why: "It shows each step.",
  openedAt: "2026-12-23T10:15:00Z",
  chars: 6840,
  ...more,
});

describe("setPlannedSources", () => {
  const FILE = [
    "# my notes on these sources",
    "records:",
    "  - id: first # keep",
    '    via: { type: local, source: notes, path: "first.md" }',
    "planned:",
    "  - id: old",
    "    why: gone",
    "# before the requests",
    "requests:",
    "  - { site: data.example.net, reason: Figures., depth: L1 } # flow",
    "extra: { kept: yes }",
    "",
  ].join("\n");

  it("starts a file with no records", () => {
    const text = setPlannedSources(undefined, [planned("a")]);
    expect(parse(text)).toEqual({ records: [], planned: [planned("a")] });
    expect(setPlannedSources("", [])).toBe("records: []\n");
  });

  it.each([
    ["LF", FILE],
    ["CRLF", FILE.replaceAll("\n", "\r\n")],
  ])("changes only the list (%s)", (_name, text) => {
    const next = setPlannedSources(text, [planned("a"), planned("b")]);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const at = text.indexOf("planned:");
    expect(next.startsWith(text.slice(0, at))).toBe(true);
    expect(next.endsWith(text.slice(text.indexOf(`requests:${eol}`)))).toBe(true);
    expect(next).toContain("# before the requests");
    expect(parse(next).planned).toEqual([planned("a"), planned("b")]);
    if (eol === "\r\n") expect(next.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("changes nothing the second time", () => {
    const once = setPlannedSources(FILE, [planned("a", { published: "2024-05-01" })]);
    expect(setPlannedSources(once, [planned("a", { published: "2024-05-01" })])).toBe(once);
  });

  it("adds the list to a file without one, and removes it when empty", () => {
    const bare = "records: [] # none yet";
    const next = setPlannedSources(bare, [planned("a")]);
    expect(next.startsWith(`${bare}\nplanned:\n`)).toBe(true);
    expect(parse(setPlannedSources(next, []))).toEqual({ records: [] });
    expect(setPlannedSources(bare, [])).toBe(bare);
  });

  it("copes with a flow mapping, and drops keys the format doesn't have", () => {
    const loaded = { ...planned("a"), file: "nodes/x/sources.yaml", index: 0 } as PlannedSource;
    expect(parse(setPlannedSources("{ records: [], planned: [] }\n", [loaded]))).toEqual({
      records: [],
      planned: [planned("a")],
    });
  });
});

it("withPlannedIds makes free ids from the titles", () => {
  const { id: _, ...source } = planned("x", { title: "The Guide" });
  const added = withPlannedIds(
    [{ id: "the-guide" }],
    [source, source, { ...source, title: "日本" }],
  );
  expect(added.map(({ id }) => id)).toEqual(["the-guide-2", "the-guide-3", "source-1"]);
});
