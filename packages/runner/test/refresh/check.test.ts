import { join } from "node:path";
import { loadRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { expect, it, vi } from "vitest";
import { affectedUnits } from "../../src/refresh/affected.js";
import { checkSources } from "../../src/refresh/check.js";
import { citedRecords } from "../../src/refresh/cited.js";
import { refreshReport } from "../../src/refresh/report.js";
import { hashSourceText } from "../../src/sources/normalize.js";
import { createPublicFetch } from "../../src/sources/public-fetch.js";
import { createSourceReaders } from "../../src/sources/readers.js";
import { PRIVATE } from "../helpers/public-web.js";
import { FIXTURES } from "../helpers/temp-repo.js";

it("indexes body citations by node and affected units without cascading to deeper layers", async () => {
  const { rig } = await loadRig(await createFsReader(join(FIXTURES, "aws-mini")));
  if (rig === undefined) throw new Error("fixture is missing");
  const { cited } = citedRecords(rig, { node: "vpc-basics" });
  expect(cited.map(({ record, citedBy }) => [record.id, citedBy])).toEqual([
    ["s1", { layers: ["L0", "L1"], overlays: ["azure"] }],
    ["s2", { layers: ["L0"], overlays: [] }],
    ["s3", { layers: ["L0"], overlays: [] }],
    ["s4", { layers: ["L1"], overlays: [] }],
    ["s5", { layers: [], overlays: ["azure"] }],
  ]);
  const [one, two, , , five] = cited;
  if (!one || !two || !five) throw new Error("fixture records are missing");
  const check = ({ node, record }: typeof one) => ({
    node,
    recordId: record.id,
    via: record.via,
    fetchedAt: record.fetchedAt,
  });
  const changed = { ...check(two), result: "changed" as const, hash: two.record.hash };
  const unreadable = {
    ...check(five),
    result: "unreadable" as const,
    problem: { code: "http_status" as const, message: "404" },
  };
  expect(affectedUnits(cited, [changed, unreadable], false)).toEqual({
    affected: [{ node: "vpc-basics", levels: ["L0"], overlays: [], because: ["s2"] }],
    notRefreshed: [{ node: "vpc-basics", levels: [], overlays: ["azure"], because: ["s5"] }],
  });
  expect(affectedUnits(cited, [changed, unreadable], true).affected[0]).toMatchObject({
    levels: ["L0"],
    overlays: ["azure"],
  });
  expect(affectedUnits(cited, [{ ...changed, ...check(one) }], false).affected[0]).toMatchObject({
    levels: ["L0", "L1"],
    overlays: ["azure"],
  });
  expect(
    citedRecords(rig, { track: "compute" }).cited.some(({ node }) => node === "vpc-basics"),
  ).toBe(false);
});

it("deduplicates reads and compares normalized hashes per record", async () => {
  const { rig } = await loadRig(await createFsReader(join(FIXTURES, "aws-mini")));
  if (rig === undefined) throw new Error("fixture is missing");
  const scope = citedRecords(rig, { node: "vpc-basics" });
  const existing = scope.cited[0];
  if (!existing) throw new Error("fixture records are missing");
  const first = {
    ...existing,
    record: { ...existing.record, hash: await hashSourceText("same\ntext") },
  };
  const second = { ...existing, node: "another-node" };
  const mcp = vi.fn(async () => ({
    problem: { code: "not_read_only" as const, message: "read only" },
  }));
  const web = vi.fn(async () => ({ text: "same  \r\ntext\n" }));
  const cited = [first, second, ...scope.cited.filter(({ record }) => record.via.type === "mcp")];
  const checks = await checkSources({ cited, readers: { web, mcp, local: vi.fn() } });
  expect(web).toHaveBeenCalledTimes(1);
  expect(checks.map(({ result }) => result)).toEqual(["unchanged", "changed", "unreadable"]);
  expect(refreshReport({ cited, uncitedRecords: 2 }, checks, true)).toMatchObject({
    checked: 3,
    unchanged: 1,
    changed: [{ node: "another-node" }],
    unreadable: [{ problem: { code: "not_read_only" } }],
    skipped: { uncitedRecords: 2 },
  });
});

it("aborts outstanding checks and starts no more than four reads", async () => {
  const { rig } = await loadRig(await createFsReader(join(FIXTURES, "aws-mini")));
  if (rig === undefined) throw new Error("fixture is missing");
  const { cited } = citedRecords(rig, {});
  const controller = new AbortController();
  const web = vi.fn(async () => new Promise<{ text: string }>(() => {}));
  const check = checkSources({
    cited,
    readers: { web, mcp: web, local: web },
    signal: controller.signal,
  });
  await vi.waitFor(() => expect(web).toHaveBeenCalledTimes(4));
  controller.abort();
  await expect(check).rejects.toMatchObject({ name: "AbortError" });
  expect(web).toHaveBeenCalledTimes(4);
});

it("a source on a private network is unreadable, not a crash", async () => {
  const { rig } = await loadRig(await createFsReader(join(FIXTURES, "aws-mini")));
  if (rig === undefined) throw new Error("fixture is missing");
  const cited = citedRecords(rig, {}).cited.filter(({ record }) => record.via.type === "web");
  expect(cited.length).toBeGreaterThan(0);
  const readers = createSourceReaders({
    registry: {},
    policy: rig.manifest.sourcePolicy,
    blocked: [],
    userAgent: "learn-rig/test",
    clientVersion: "0.0.0",
    fetch: createPublicFetch({ resolve: async () => [PRIVATE] }),
  });
  const checks = await checkSources({ cited, readers });
  for (const check of checks) {
    expect(check).toMatchObject({ result: "unreadable", problem: { code: "private_address" } });
  }
});
