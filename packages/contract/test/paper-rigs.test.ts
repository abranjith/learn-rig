import { describe, expect, it } from "vitest";
import { KIND_REGISTRY } from "../src/index.js";
import { check, paperRigFiles } from "./helpers/rig-files.js";

const RIGS = ["aws-mini", "spanish-mini", "swimming-mini"] as const;

async function load(name: string) {
  const { result, diagnostics } = await check(await paperRigFiles(name));
  if (result.rig === undefined) {
    throw new Error(`${name} did not load`);
  }
  return { rig: result.rig, diagnostics };
}

describe("paper rigs", () => {
  it.each(RIGS)("%s loads with no errors and no warnings", async (name) => {
    const { rig, diagnostics } = await load(name);
    expect(diagnostics).toEqual([]);
    expect(rig.manifest.id).toBe(name);
  });

  it("together use every registered kind", async () => {
    const used = new Set<string>();
    for (const name of RIGS) {
      const { rig } = await load(name);
      for (const content of rig.content.values()) {
        for (const layer of content.layers) {
          for (const kind of layer.kindsUsed.keys()) {
            used.add(kind);
          }
          if (layer.hunches.length > 0) used.add("hunch");
          if (layer.beats.length > 0) used.add("beat");
          if (layer.beats.some((b) => b.blocks.some((block) => block.kind === "prose")))
            used.add("prose");
        }
        for (const item of content.practice) {
          used.add(item.kind);
        }
      }
    }
    expect([...KIND_REGISTRY.keys()].filter((kind) => !used.has(kind))).toEqual([]);
  });

  it("only swimming-mini has uncited beats", async () => {
    for (const name of RIGS) {
      const { rig } = await load(name);
      const uncited = [...rig.content.values()]
        .flatMap((c) => c.layers)
        .reduce((sum, layer) => sum + layer.uncitedBeatCount, 0);
      if (name === "swimming-mini") {
        expect(rig.manifest.citations).toBe("optional");
        expect(uncited).toBeGreaterThan(0);
      } else {
        expect(uncited, name).toBe(0);
      }
    }
  });

  it("each non-technical rig carries one kind proposal", async () => {
    expect((await load("aws-mini")).rig.proposals).toHaveLength(0);
    expect((await load("spanish-mini")).rig.proposals.map((p) => p.meta?.id)).toEqual([
      "pronunciation-drill",
    ]);
    expect((await load("swimming-mini")).rig.proposals.map((p) => p.meta?.id)).toEqual([
      "practice-log",
    ]);
  });
});
