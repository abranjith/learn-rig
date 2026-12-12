import { describe, expect, it } from "vitest";
import type { Rig } from "../../src/index.js";
import { idStabilityGate } from "../../src/index.js";
import { check, edit, paperRigFiles, type RigFiles, withCode } from "../helpers/rig-files.js";

const CURRICULUM = "curriculum.yaml";
const PRACTICE = "nodes/vpc-basics/practice.yaml";

async function rigOf(files: RigFiles): Promise<Rig> {
  const { result } = await check(files);
  if (result.rig === undefined) {
    throw new Error("rig did not load");
  }
  return result.rig;
}

async function compare(change: (files: RigFiles) => RigFiles) {
  const files = await paperRigFiles("aws-mini");
  const previous = await rigOf(files);
  return idStabilityGate(await rigOf(change({ ...files })), previous);
}

const NEW_ITEM =
  "  - id: q-vpc-new\n    kind: choice\n    role: follow_up\n    level: L0\n    tests: b1\n    payload: { prompt: p, options: [{ id: a, text: a }, { id: b, text: b }], answer: [a], explanation: e }\n";

describe("id-stability gate", () => {
  it.each<[string, (f: RigFiles) => RigFiles]>([
    ["no change", (f) => f],
    [
      "retiring a node",
      (f) =>
        edit(
          f,
          CURRICULUM,
          "      - id: networking-overview\n",
          "      - id: networking-overview\n        retired: true\n",
        ),
    ],
    [
      "renaming a node with an alias",
      (f) => {
        const renamed = edit(
          f,
          CURRICULUM,
          "      - id: subnets-and-routing\n",
          "      - id: subnets\n        formerly: [subnets-and-routing]\n",
        );
        const moved = edit(
          renamed,
          CURRICULUM,
          "requires: [subnets-and-routing]",
          "requires: [subnets]",
        );
        const out: RigFiles = {};
        for (const [path, text] of Object.entries(moved)) {
          out[path.replace("nodes/subnets-and-routing/", "nodes/subnets/")] = text;
        }
        return out;
      },
    ],
    [
      "retiring an item",
      (f) => edit(f, PRACTICE, "    tests: b1\n", "    tests: b1\n    retired: true\n"),
    ],
    ["adding new ids", (f) => edit(f, PRACTICE, "items:\n", `items:\n${NEW_ITEM}`)],
    [
      "regenerating a layer with unchanged questions",
      (f) => edit(f, "nodes/vpc-basics/L0.md", "ready to use.", "ready to use from day one."),
    ],
  ])("passes %s", async (_name, change) => {
    const errors = (await compare(change)).filter((d) => d.severity === "error");
    expect(errors).toEqual([]);
  });

  it.each<[string, (f: RigFiles) => RigFiles, string]>([
    [
      "a deleted node",
      (f) => edit(f, CURRICULUM, / {6}- id: networking-overview\n(?: {8}[^\n]*\n)*/, ""),
      "id.removed",
    ],
    [
      "a deleted item",
      (f) => edit(f, PRACTICE, / {2}- id: q-vpc-range\n(?: {4}[^\n]*\n)*/, ""),
      "id.removed",
    ],
    [
      "a deleted bridge",
      (f) => edit(f, "rig.yaml", /bridges:\n(?: {2}[^\n]*\n)*/, "bridges: []\n"),
      "id.removed",
    ],
    ["a reused retired id", (f) => edit(f, PRACTICE, "    retired: true\n", ""), "id.unretired"],
    [
      "a reused retired node",
      (f) => edit(f, CURRICULUM, /(id: nat-gateways\n(?: {8}[^\n]*\n)*?) {8}retired: true\n/, "$1"),
      "id.unretired",
    ],
    [
      "a changed question with the same id",
      (f) => edit(f, PRACTICE, "What do you choose when", "What must you choose when"),
      "id.item.changed",
    ],
    [
      "a changed uuid",
      (f) =>
        edit(
          f,
          "rig.yaml",
          "uuid: 72b1b4b8-a232-4270-87ad-a64eb202e625",
          "uuid: 961bdf88-39d4-47ad-939b-e842f6cd7125",
        ),
      "id.uuid.changed",
    ],
  ])("fails %s", async (_name, change, code) => {
    const found = withCode(await compare(change), code);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((d) => d.severity === "error")).toBe(true);
  });

  it("explains a changed question", async () => {
    const [found] = withCode(
      await compare((f) =>
        edit(f, PRACTICE, "What do you choose when", "What must you choose when"),
      ),
      "id.item.changed",
    );
    expect(found).toMatchObject({ file: PRACTICE, field: "items[1]" });
    expect(found?.message).toContain("new id");
  });

  it("does not compare a retired item's content", async () => {
    const found = await compare((f) =>
      edit(f, PRACTICE, "Is there a default VPC?", "Is there a default network?"),
    );
    expect(withCode(found, "id.item.changed")).toEqual([]);
  });

  it("warns about an alias that never existed", async () => {
    const found = withCode(
      await compare((f) =>
        edit(f, CURRICULUM, "formerly: [vpc-intro]", "formerly: [vpc-intro, made-up]"),
      ),
      "id.alias.unknown",
    );
    expect(found).toEqual([expect.objectContaining({ severity: "warning" })]);
    expect(found[0]?.message).toContain("made-up");
  });

  it("runs through validateRig when a previous rig is given", async () => {
    const files = await paperRigFiles("aws-mini");
    const previous = await rigOf(files);
    const changed = edit(files, PRACTICE, "What do you choose when", "What must you choose when");
    const { diagnostics } = await check(changed, { previous });
    expect(withCode(diagnostics, "id.item.changed")).toHaveLength(1);
    expect(withCode((await check(changed)).diagnostics, "id.item.changed")).toEqual([]);
  });
});
