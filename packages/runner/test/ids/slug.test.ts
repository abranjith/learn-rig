import { CONTENT_ID_PATTERN } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { toContentId, withSuffix } from "../../src/ids/slug.js";

describe("toContentId", () => {
  it.each([
    ["Q1: Qué pasa?", "q1-que-pasa"],
    ["already-fine", "already-fine"],
    ["  Spaces   and__underscores  ", "spaces-and-underscores"],
    ["Ça va? Ñandú!", "ca-va-nandu"],
    ["--leading and trailing--", "leading-and-trailing"],
    ["UPPER CASE", "upper-case"],
  ])("%j → %s", (suggestion, expected) => {
    expect(toContentId(suggestion, "item")).toBe(expected);
  });

  it.each(["", "!!!", "日本語", "   "])("falls back to <prefix>-1 for %j", (suggestion) => {
    expect(toContentId(suggestion, "item")).toBe("item-1");
  });

  it("cleans the fallback prefix too", () => {
    expect(toContentId("", "Beat ID")).toBe("beat-id-1");
    expect(toContentId("", "!!")).toBe("id-1");
  });

  it("trims long suggestions to 120 characters without a trailing hyphen", () => {
    const id = toContentId(`${"a".repeat(119)} b${"c".repeat(50)}`, "x");
    expect(id.length).toBeLessThanOrEqual(120);
    expect(id).toMatch(CONTENT_ID_PATTERN);
  });
});

describe("withSuffix", () => {
  it("adds -n and stays within 128 characters", () => {
    expect(withSuffix("q1", 2)).toBe("q1-2");
    const long = withSuffix("a".repeat(128), 12);
    expect(long).toHaveLength(128);
    expect(long.endsWith("-12")).toBe(true);
  });
});
