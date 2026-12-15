import { expect, it } from "vitest";
import { parse } from "yaml";
import { mergeSourceRecords } from "../../src/sources/sources-file.js";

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
