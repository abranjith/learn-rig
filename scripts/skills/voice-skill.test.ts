import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDomainTerms, domainTermsConfigSchema } from "../checks/domain-terms.ts";

// Plan §8. FEAT-016 moves these terms to the copy module's config.
const banned =
  "rig, node, track, layer, L0–L9, bridge, job, arena, boss, paper rig, dry run, fog, freeze, quest, citation".split(
    ", ",
  );
const read = (name: string) => readFileSync(`skills/learn-rig-voice/references/${name}.md`, "utf8");
it("maps every banned term and excludes it from replacements", () => {
  const text = read("vocabulary");
  expect(text.trim().split("\n").at(-1)?.split(", ")).toEqual(banned);
  const terms = text
    .split("\n")
    .filter((s) => s.startsWith("|"))
    .map((row) => row.split("|")[1]?.toLowerCase().trim());
  const examples = read("examples")
    .split("\n")
    .filter((s) => s.startsWith("|"))
    .slice(2);
  expect(examples.length).toBeGreaterThanOrEqual(6);
  for (const word of banned) {
    expect(terms.some((term) => term?.includes(word.toLowerCase()))).toBe(true);
    const pattern = new RegExp(`\\b${word === "L0–L9" ? "L[0-9]" : word}s?\\b`, "i");
    for (const row of examples) expect(row.split("|")[2]).not.toMatch(pattern);
  }
});
it("fits the prompt budget and passes the runner's domain scan", () => {
  const text = read("content-voice");
  expect(text.length).toBeLessThanOrEqual(1500);
  const config = domainTermsConfigSchema.parse(
    JSON.parse(readFileSync("scripts/checks/config/domain-terms.json", "utf8")),
  );
  expect(
    checkDomainTerms([{ path: "packages/runner/skills/author/SKILL.md", text }], config),
  ).toEqual([]);
});
