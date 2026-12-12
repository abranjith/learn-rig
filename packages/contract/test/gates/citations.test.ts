import { describe, expect, it } from "vitest";
import type { GateContext } from "../../src/index.js";
import { check, edit, paperRigFiles, type RigFiles, withCode } from "../helpers/rig-files.js";

const VPC_L0 = "nodes/vpc-basics/L0.md";
const SUBNETS_L0 = "nodes/subnets-and-routing/L0.md";
const OVERLAY = "nodes/vpc-basics/bridges/azure.md";

async function run(files: RigFiles, context: GateContext = {}) {
  return check(files, context);
}

async function aws(path: string, from: string | RegExp, to: string) {
  return edit(await paperRigFiles("aws-mini"), path, from, to);
}

describe("citations gate", () => {
  it.each([
    ["an uncited beat", VPC_L0, '::::beat{#b2 cite="s2"}', "::::beat{#b2}", 25, "beat#b2"],
    [
      "an uncited cheat-sheet row",
      VPC_L0,
      '{#r2 term="CIDR block" cite="s1"}',
      '{#r2 term="CIDR block"}',
      35,
      "cheatsheet.row#r2.cite",
    ],
    [
      "an uncited mapping row",
      OVERLAY,
      '{#m2 from="VNet address space" to="VPC CIDR block" cite="s1 s5"}',
      '{#m2 from="VNet address space" to="VPC CIDR block"}',
      12,
      "mapping.map#m2.cite",
    ],
  ])("required mode: reports %s at its line", async (_name, path, from, to, line, field) => {
    const found = withCode((await run(await aws(path, from, to))).diagnostics, "citation.missing");
    expect(found).toEqual([
      expect.objectContaining({ file: path, line, field: expect.stringContaining(field) }),
    ]);
  });

  it("optional mode: an uncited beat passes and is counted", async () => {
    let files = await aws(VPC_L0, '::::beat{#b2 cite="s2"}', "::::beat{#b2}");
    files = edit(files, "rig.yaml", "citations: required", "citations: optional");
    const { diagnostics, result } = await run(files);
    expect(withCode(diagnostics, "citation.missing")).toEqual([]);
    const layer = result.rig?.content.get("vpc-basics")?.layers.find((l) => l.level === 0);
    expect(layer?.uncitedBeatCount).toBe(1);
  });

  it("exempts the hunch and analogies", async () => {
    const { diagnostics } = await run(await paperRigFiles("aws-mini"));
    expect(withCode(diagnostics, "citation.missing")).toEqual([]);
    const subnets = (await paperRigFiles("aws-mini"))[SUBNETS_L0] ?? "";
    expect(subnets).toContain(":::analogy");
  });

  it("reports a citation to an id missing from sources.yaml", async () => {
    const found = withCode(
      (await run(await aws(VPC_L0, '{#b2 cite="s2"}', '{#b2 cite="s9"}'))).diagnostics,
      "citation.unknown",
    );
    expect(found).toEqual([expect.objectContaining({ file: VPC_L0, line: 25 })]);
  });

  it("reports a citation to another node's source id", async () => {
    // s4 exists in vpc-basics/sources.yaml, not in subnets-and-routing's.
    const found = withCode(
      (await run(await aws(SUBNETS_L0, '{#b2 cite="s2"}', '{#b2 cite="s4"}'))).diagnostics,
      "citation.unknown",
    );
    expect(found).toEqual([expect.objectContaining({ file: SUBNETS_L0 })]);
  });

  it("reports a front-matter source that does not exist", async () => {
    const found = withCode(
      (await run(await aws(VPC_L0, "sources: [s1, s2, s3]", "sources: [s1, s2, s3, s9]")))
        .diagnostics,
      "citation.unknown",
    );
    expect(found).toEqual([
      expect.objectContaining({ file: VPC_L0, field: "sources[3]", line: 6 }),
    ]);
  });

  it("warns when a cited id is not listed in the front matter", async () => {
    const found = withCode(
      (await run(await aws(VPC_L0, "sources: [s1, s2, s3]", "sources: [s1, s3]"))).diagnostics,
      "citation.unlisted",
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((d) => d.severity === "warning")).toBe(true);
  });

  it("checks recorded ids only when they are given", async () => {
    const files = await paperRigFiles("aws-mini");
    const all = new Map([["vpc-basics", new Set(["s1", "s2", "s3", "s4", "s5"])]]);
    expect(
      withCode((await run(files, { recordedSourceIds: all })).diagnostics, "citation.unrecorded"),
    ).toEqual([]);

    const partial = new Map([["vpc-basics", new Set(["s1", "s3", "s4", "s5"])]]);
    const found = withCode(
      (await run(files, { recordedSourceIds: partial })).diagnostics,
      "citation.unrecorded",
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((d) => d.message.includes("s2"))).toBe(true);
    expect(found.every((d) => d.file.startsWith("nodes/vpc-basics/"))).toBe(true);
  });
});
