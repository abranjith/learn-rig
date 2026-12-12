import { describe, expect, it } from "vitest";
import { check, edit, paperRigFiles, withCode } from "../helpers/rig-files.js";

const VPC_L0 = "nodes/vpc-basics/L0.md";
const VPC_L1 = "nodes/vpc-basics/L1.md";

async function wordCount(file: string): Promise<number> {
  const { result } = await check(await paperRigFiles("aws-mini"));
  const layer = result.rig?.content.get("vpc-basics")?.layers.find((l) => l.file === file);
  if (layer === undefined) {
    throw new Error(`no layer ${file}`);
  }
  return layer.wordCount;
}

async function overBudget(budget: string, newBudget: number) {
  const files = edit(
    await paperRigFiles("aws-mini"),
    "rig.yaml",
    budget,
    `wordBudget: ${newBudget}`,
  );
  return withCode((await check(files)).diagnostics, "layer.budget.exceeded");
}

describe("budgets gate", () => {
  it("passes a layer exactly at its budget", async () => {
    const count = await wordCount(VPC_L0);
    const found = await overBudget("wordBudget: 450", count);
    expect(found.filter((d) => d.file === VPC_L0)).toEqual([]);
  });

  it("reports a layer one word over, with the count and budget", async () => {
    const count = await wordCount(VPC_L0);
    const found = (await overBudget("wordBudget: 450", count - 1)).filter((d) => d.file === VPC_L0);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain(String(count));
    expect(found[0]?.message).toContain(String(count - 1));
  });

  it("applies the L1 budget to L1 layers only", async () => {
    const count = await wordCount(VPC_L1);
    const found = await overBudget("wordBudget: 1500", count - 1);
    expect(found.map((d) => d.file)).toEqual([VPC_L1]);
  });
});
