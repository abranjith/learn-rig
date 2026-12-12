import { describe, expect, it } from "vitest";
import { check, edit, paperRigFiles, withCode } from "../helpers/rig-files.js";

const VPC_L0 = "nodes/vpc-basics/L0.md";
const SUBNETS_L0 = "nodes/subnets-and-routing/L0.md";

async function layerEdit(path: string, from: string | RegExp, to: string) {
  return (await check(edit(await paperRigFiles("aws-mini"), path, from, to))).diagnostics;
}

describe("layer-shape gate", () => {
  it.each([
    ["a missing hunch", VPC_L0, /::::hunch[\s\S]*?\n::::\n/, "", "layer.hunch.missing"],
    ["a hunch without reveal", VPC_L0, /:::reveal[\s\S]*?\n:::\n/, "", "layer.hunch.reveal"],
    [
      "a hunch that is not first",
      VPC_L0,
      /(::::hunch[\s\S]*?\n::::\n)\n(::::beat\{#b1[\s\S]*?\n::::\n)/,
      "$2\n$1",
      "layer.hunch.order",
    ],
    ["two beats", VPC_L0, /::::beat\{#b3[\s\S]*?\n::::\n/, "", "layer.beats.count"],
    ["a duplicate beat id", VPC_L0, "::::beat{#b3", "::::beat{#b2", "layer.beat.id"],
    [
      "a beat without an id",
      VPC_L0,
      '::::beat{#b3 cite="s3"}',
      '::::beat{cite="s3"}',
      "layer.beat.id",
    ],
    ["an analogy without breaks", SUBNETS_L0, /::breaks\[.*\]\n/, "", "analogy.breaks.missing"],
    [
      "an analogy without familiar",
      SUBNETS_L0,
      'familiar="An office building" ',
      "",
      "analogy.fields",
    ],
    [
      "a cheat sheet before the beats",
      VPC_L0,
      /(::::beat\{#b3[\s\S]*?\n::::\n)\n(:::cheatsheet[\s\S]*?\n:::\n)/,
      "$2\n$1",
      "layer.cheatsheet.order",
    ],
    ["a cheat-sheet row without a term", VPC_L0, ' term="VPC"', "", "layer.cheatsheet.row"],
    ["a duplicate cheat-sheet row id", VPC_L0, "{#r2 ", "{#r1 ", "layer.cheatsheet.row"],
  ])("reports %s", async (_name, path, from, to, code) => {
    const found = withCode(await layerEdit(path, from, to), code);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]?.file).toBe(path);
  });

  it("reports seven beats", async () => {
    const extra = Array.from(
      { length: 4 },
      (_, i) => `::::beat{#x${i} cite="s1"}\nMore.\n::::\n`,
    ).join("\n");
    const found = withCode(
      await layerEdit(VPC_L0, ":::cheatsheet", `${extra}\n:::cheatsheet`),
      "layer.beats.count",
    );
    expect(found[0]?.message).toContain("this one has 7");
  });

  it("reports a layer for an undeclared level", async () => {
    const files = await paperRigFiles("aws-mini");
    files["nodes/vpc-basics/L3.md"] = files[VPC_L0] ?? "";
    expect(withCode((await check(files)).diagnostics, "layer.level.undeclared")).toEqual([
      expect.objectContaining({ file: "nodes/vpc-basics/L3.md" }),
    ]);
  });

  it("reports a layer on a boss node", async () => {
    const files = await paperRigFiles("aws-mini");
    files["nodes/networking-boss/L0.md"] = files["nodes/networking-overview/L0.md"] ?? "";
    expect(withCode((await check(files)).diagnostics, "layer.boss")).toHaveLength(1);
  });

  it("reports missing front matter, and invalid front matter with a line", async () => {
    const missing = await layerEdit(VPC_L0, /^---[\s\S]*?\n---\n/, "");
    expect(withCode(missing, "layer.meta.missing")).toHaveLength(1);
    const invalid = await layerEdit(VPC_L0, "status: draft", "status: done");
    expect(withCode(invalid, "layer.meta.invalid")).toEqual([
      expect.objectContaining({ field: "status", line: 2 }),
    ]);
  });

  it("reports runner metadata without a job id", async () => {
    const found = await layerEdit(
      "nodes/vpc-basics/L1.md",
      "  job: 01JF8Z6Q3W9XK2M4N5P6R7S8T9\n",
      "",
    );
    expect(withCode(found, "layer.meta.invalid")).toEqual([
      expect.objectContaining({ field: "generated.job" }),
    ]);
  });
});

describe("kinds gate", () => {
  it("reports a non-core kind that is used but not declared", async () => {
    const found = withCode(
      await layerEdit("rig.yaml", "  callout: ^1.0.0\n", ""),
      "kind.undeclared",
    );
    expect(found).toEqual([expect.objectContaining({ file: VPC_L0, field: "callout" })]);
    expect(found[0]?.message).toContain("callout: ^1.0.0");
  });

  it("reports an unknown declared kind", async () => {
    const found = withCode(
      await layerEdit("rig.yaml", "  callout: ^1.0.0\n", "  callout: ^1.0.0\n  sparkle: ^1.0.0\n"),
      "kind.unknown",
    );
    expect(found).toEqual([expect.objectContaining({ file: "rig.yaml", field: "kinds.sparkle" })]);
  });

  it("reports an undeclared practice kind once", async () => {
    const found = withCode(
      await layerEdit("rig.yaml", "  flashcard: ^1.0.0\n", ""),
      "kind.undeclared",
    );
    expect(found).toEqual([expect.objectContaining({ field: "items[6].kind" })]);
  });

  it("never asks for core kinds to be declared", async () => {
    const { diagnostics } = await check(await paperRigFiles("aws-mini"));
    expect(withCode(diagnostics, "kind.undeclared")).toEqual([]);
  });
});
