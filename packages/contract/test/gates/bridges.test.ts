import { describe, expect, it } from "vitest";
import { check, edit, paperRigFiles, type RigFiles, withCode } from "../helpers/rig-files.js";

const OVERLAY = "nodes/vpc-basics/bridges/azure.md";

async function run(files: RigFiles) {
  return (await check(files)).diagnostics;
}

async function editOverlay(from: string | RegExp, to: string) {
  return run(edit(await paperRigFiles("aws-mini"), OVERLAY, from, to));
}

describe("bridges gate", () => {
  it("reports an overlay for an undeclared bridge", async () => {
    const files = await paperRigFiles("aws-mini");
    files["nodes/vpc-basics/bridges/gcp.md"] = files[OVERLAY] ?? "";
    const found = withCode(await run(files), "bridge.undeclared");
    expect(found).toEqual([expect.objectContaining({ file: "nodes/vpc-basics/bridges/gcp.md" })]);
  });

  it.each([
    ["no mapping block", /:::mapping[\s\S]*?\n:::\n/, "", "bridge.mapping.missing"],
    [
      "an empty mapping block",
      /:::mapping\n[\s\S]*?\n:::\n/,
      ":::mapping\n:::\n",
      "bridge.mapping.missing",
    ],
    ["a row without `to`", ' to="VPC CIDR block"', "", "bridge.row.fields"],
    ["a row without an id", "{#m2 from=", "{from=", "bridge.row.id"],
    ["a duplicate row id", "{#m2 ", "{#m1 ", "bridge.row.id"],
    ["no breaks block", /:::breaks[\s\S]*?\n:::\n/, "", "bridge.breaks.missing"],
    [
      "an empty breaks block",
      /:::breaks\n[\s\S]*?\n:::\n/,
      ":::breaks\n:::\n",
      "bridge.breaks.missing",
    ],
    [
      "two mapping blocks",
      ":::false-friends",
      ':::mapping\n::map[x]{#m3 from="a" to="b" cite="s1"}\n:::\n\n:::false-friends',
      "bridge.mapping.duplicate",
    ],
  ])("reports %s", async (_name, from, to, code) => {
    const found = withCode(await editOverlay(from, to), code);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]?.file).toBe(OVERLAY);
  });

  it("gives a row error the row's line", async () => {
    const found = withCode(await editOverlay(' to="VPC CIDR block"', ""), "bridge.row.fields");
    expect(found[0]?.line).toBe(12);
  });

  it("reports an overlay on the boss node", async () => {
    const files = await paperRigFiles("aws-mini");
    files["nodes/networking-boss/bridges/azure.md"] = files[OVERLAY] ?? "";
    expect(withCode(await run(files), "bridge.node.boss")).toHaveLength(1);
  });

  it("reports an overlay on a node with no authored layer", async () => {
    const files = await paperRigFiles("aws-mini");
    files["nodes/networking-overview/bridges/azure.md"] = files[OVERLAY] ?? "";
    delete files["nodes/networking-overview/L0.md"];
    expect(withCode(await run(files), "bridge.node.unauthored")).toHaveLength(1);
  });

  it("accepts a declared bridge with no overlays", async () => {
    const files = await paperRigFiles("aws-mini");
    for (const path of Object.keys(files)) {
      if (path.includes("/bridges/")) {
        delete files[path];
      }
    }
    const practice = Object.keys(files).filter((p) => p.endsWith("practice.yaml"));
    for (const path of practice) {
      files[path] = (files[path] ?? "").replace(
        / {2}- id: [^\n]+\n(?: {4}[^\n]*\n)*? {4}bridge: [\s\S]*?(?=\n {2}- id:|\n?$)/g,
        "",
      );
    }
    const diagnostics = await run(files);
    expect(diagnostics.filter((d) => d.code.startsWith("bridge."))).toEqual([]);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });
});
