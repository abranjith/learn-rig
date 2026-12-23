import type { PlannedSource } from "@learn-rig/contract";
import { expect, it } from "vitest";
import { plannedSourcesFile } from "../../src/sources/planned.js";

it("keeps each source on one line, with optional publication dates", () => {
  const fields = {
    id: "a",
    title: "**Title**\n# Heading",
    why: "Example\r\nonly",
    mediaType: "text/plain",
    chars: 30,
    openedAt: "2026-12-23T00:00:00Z",
  };
  const sources: PlannedSource[] = [
    { ...fields, via: { type: "local", source: "notes", path: "a.md" } },
    {
      ...fields,
      via: { type: "web", tool: "web", url: "https://example.org/" },
      published: "2025-01-01",
    },
    { ...fields, via: { type: "mcp", tool: "read", source: "docs", args: { page: 1 } } },
  ];
  const lines = plannedSourcesFile(sources).trimEnd().split("\n").slice(2);
  expect(lines).toHaveLength(3);
  expect(lines[0]).toContain("notes/a.md");
  expect(lines[0]).not.toContain("published");
  expect(lines[1]).toContain("https://example.org/");
  expect(lines[1]).toContain("2025-01-01");
  expect(lines[2]).toContain("docs read");
  expect(lines[2]).toContain(fields.openedAt);
});
