import { readFileSync } from "node:fs";
import * as ui from "@learn-rig/ui";
import { expect, it } from "vitest";
import { findBannedTerms } from "../../../../scripts/checks/match-vocabulary.ts";
import { ApiError } from "../../src/api/client.js";
import { describeApiError } from "../../src/api/errors.js";
import * as copy from "../../src/copy/index.js";

const { banned } = JSON.parse(readFileSync("scripts/checks/config/vocabulary.json", "utf8"));
function check(value: unknown) {
  if (typeof value === "function") {
    for (const sample of [0, 1, 2, "Azure", "Networking review"]) check(value(sample, 2, 2));
  } else if (typeof value === "string") {
    expect(findBannedTerms(value, banned), value).toEqual([]);
    expect(value).toMatch(/^[^a-z]/);
    expect(value.slice(1)).not.toMatch(/\b(?!(?:XP|AI)\b)[A-Z]{2,}\b/);
  } else if (value instanceof Map) {
    for (const message of value.values()) check(message);
  } else if (value && typeof value === "object")
    for (const [key, v] of Object.entries(value)) if (key !== "cli" && key !== "id") check(v);
}
it("uses plain sentence case", () => check(copy));
it("labels depths", () => {
  expect(copy.depthLabel([{ label: "Overview" }], 0)).toBe("Overview");
  expect(copy.depthLabel([], 2)).toBe("Depth 3");
});
it("defines each term once in alphabetical order", () => {
  const names = copy.glossary.map((x) => x.term.toLowerCase());
  expect(names).toEqual(expect.arrayContaining(["rank", "level", "sticker book", "your journey"]));
  expect(names).toEqual([...new Set(names)].sort((a, b) => a.localeCompare(b)));
  expect(new Set(copy.glossary.map((x) => x.id)).size).toBe(names.length);
  for (const name of Object.values(copy.terms))
    expect(names).toContain((typeof name === "function" ? name("") : name).toLowerCase());
});
it("maps errors without exposing server details", () => {
  for (const [code, message] of copy.messages)
    expect(describeApiError(new ApiError(400, code, "private"))).toBe(message);
  expect(describeApiError(new ApiError(400, "unknown", "private"))).toBe(copy.fallback);
});

it("keeps every default label free of jargon", () => {
  function inspect(v: unknown) {
    if (typeof v === "string") expect(findBannedTerms(v, banned), v).toEqual([]);
    else if (typeof v === "function") for (const n of [0, 1, 2]) inspect(v(n, 2));
    else if (v && typeof v === "object") Object.values(v).forEach(inspect);
  }
  for (const [key, labels] of Object.entries(ui))
    if (/^DEFAULT_.*_LABELS$/.test(key)) inspect(labels);
});
