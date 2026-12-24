import type { Rig } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import type { SourceCheck } from "../../src/refresh/check.js";
import type { CitedRecord } from "../../src/refresh/cited.js";
import { planRefresh } from "../../src/refresh/plan.js";
import { refreshPreview, refreshReport, rewriteLines } from "../../src/refresh/report.js";

const via = (name: string) => ({
  type: "web" as const,
  tool: "web",
  url: `https://example.org/${name}`,
});
const record = (
  node: string,
  id: string,
  layers: string[],
  overlays: string[] = [],
): CitedRecord => ({
  node,
  record: { id, via: via(id), fetchedAt: "2026-12-01T00:00:00Z", hash: `sha256:${"0".repeat(64)}` },
  citedBy: { layers, overlays },
});
const CITED = [
  record("water", "s1", ["L0", "L1"]),
  record("water", "s2", ["L1"], ["azure"]),
  record("soil", "s1", ["L0"]),
];
const layer = (level: number, status: string) => ({ level, meta: { status } });
const RIG = {
  content: new Map([
    ["water", { layers: [layer(0, "reviewed"), layer(1, "draft")] }],
    ["soil", { layers: [layer(0, "reviewed")] }],
  ]),
} as unknown as Rig;

type Result = "unchanged" | "changed" | "unreadable";
const check = ({ node, record: { id, ...rest } }: CitedRecord, result: Result): SourceCheck => {
  const identity = { node, recordId: id, via: rest.via, fetchedAt: rest.fetchedAt };
  return result === "unreadable"
    ? { ...identity, result, problem: { code: "timeout", message: "PRIVATE detail" } }
    : { ...identity, result, hash: `sha256:${"1".repeat(64)}` };
};
function preview(results: readonly Result[], limit?: number, includeUnreadable = false) {
  const checks = CITED.map((cited, index) => check(cited, results[index] as Result));
  const report = refreshReport({ cited: CITED, uncitedRecords: 0 }, checks, includeUnreadable);
  const tasks = planRefresh(RIG, report.affected, limit);
  return refreshPreview(RIG, checks, report, tasks);
}

describe("refreshPreview", () => {
  it("lists what is rewritten, and which of it a person checked", async () => {
    const plan = await preview(["changed", "changed", "changed"]);
    expect(plan.rewrite).toEqual([
      { node: "soil", levels: ["L0"], bridges: [], checkedByPerson: ["L0"] },
      { node: "water", levels: ["L0", "L1"], bridges: ["azure"], checkedByPerson: ["L0"] },
    ]);
    expect(plan.leftAlone).toEqual([]);
    expect(JSON.stringify(plan)).not.toContain("PRIVATE");
  });

  it("the limit and unreadable sources leave topics alone", async () => {
    const limited = await preview(["changed", "unchanged", "changed"], 1);
    expect(limited.rewrite.map(({ node }) => node)).toEqual(["water"]);
    expect(limited.leftAlone).toEqual([{ node: "soil", levels: ["L0"], bridges: [] }]);
    const all = await preview(["changed", "unchanged", "changed"]);
    expect(all.digest).not.toBe(limited.digest);
    const unread = await preview(["unchanged", "unchanged", "unreadable"]);
    expect(unread).toMatchObject({
      rewrite: [],
      unreadable: [{ node: "soil", code: "timeout" }],
      leftAlone: [{ node: "soil" }],
    });
    const included = await preview(["unchanged", "unchanged", "unreadable"], undefined, true);
    expect(included.rewrite).toHaveLength(1);
    expect(included.digest).not.toBe(unread.digest);
  });

  it("the order of the checks doesn't matter", async () => {
    const results: Result[] = ["changed", "unreadable", "unchanged"];
    const checks = CITED.map((cited, index) => check(cited, results[index] as Result));
    const report = refreshReport({ cited: CITED, uncitedRecords: 0 }, checks, false);
    const tasks = planRefresh(RIG, report.affected);
    const one = await refreshPreview(RIG, checks, report, tasks);
    const other = await refreshPreview(RIG, [...checks].reverse(), report, [...tasks].reverse());
    expect(other.digest).toBe(one.digest);
  });
});

it("rewriteLines words the counts", () => {
  const unit = (checkedByPerson: string[]) => ({
    node: "a",
    levels: ["L0"],
    bridges: [],
    checkedByPerson,
  });
  expect(rewriteLines({ rewrite: [], unreadable: [] })).toEqual([
    "nothing to rewrite: every cited source is unchanged",
  ]);
  expect(rewriteLines({ rewrite: [unit([])], unreadable: [] })).toEqual([]);
  expect(rewriteLines({ rewrite: [unit(["L0"])], unreadable: [] })).toEqual([
    "1 of these lessons was checked by a person and will need checking again.",
  ]);
  expect(rewriteLines({ rewrite: [unit(["L0", "L1"])], unreadable: [] })).toEqual([
    "2 of these lessons were checked by a person and will need checking again.",
  ]);
});
