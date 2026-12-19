import { describe, expect, it } from "vitest";
import { check, edit, paperRigFiles, type RigFiles, withCode } from "../helpers/rig-files.js";

const VPC = "nodes/vpc-basics/practice.yaml";
const SUBNETS = "nodes/subnets-and-routing/practice.yaml";
const BOSS = "nodes/compute-boss/practice.yaml";

async function run(files: RigFiles) {
  return (await check(files)).diagnostics;
}

async function editVpc(from: string | RegExp, to: string, path = VPC) {
  return run(edit(await paperRigFiles("aws-mini"), path, from, to));
}

describe("practice gate", () => {
  it("passes the paper rig", async () => {
    expect(await run(await paperRigFiles("aws-mini"))).toEqual([]);
  });

  it.each([
    [
      "a follow-up without tests",
      "    tests: b2\n    formerly",
      "    formerly",
      "practice.followup.fields",
      "items[0]",
    ],
    [
      "a follow-up without a level",
      "    level: L0\n    tests: b2\n    formerly",
      "    tests: b2\n    formerly",
      "practice.followup.fields",
      "items[0]",
    ],
    [
      "tests naming a beat of another layer",
      "    tests: b2\n    formerly",
      "    tests: b9\n    formerly",
      "practice.tests.unknown",
      "items[0].tests",
    ],
    [
      "a follow-up for an unauthored level",
      "    level: L0\n    tests: b2\n    formerly",
      "    level: L2\n    tests: b2\n    formerly",
      "practice.followup.layer",
      "items[0].level",
    ],
    [
      "a follow-up that is not a choice",
      "  - id: q-vpc-range\n    kind: choice",
      "  - id: q-vpc-range\n    kind: flashcard",
      "practice.role.kind",
      "items[1].kind",
    ],
    [
      "an unknown practice kind",
      "  - id: q-vpc-range\n    kind: choice",
      "  - id: q-vpc-range\n    kind: essay",
      "practice.kind.unknown",
      "items[1].kind",
    ],
    [
      "an answer naming a missing option",
      "      answer: [a, b]",
      "      answer: [a, d]",
      "choice.answer.unknown",
      "items[4].payload.answer[1]",
    ],
    [
      "a duplicate option id",
      "        - { id: c, text: Overlapping CIDR ranges }",
      "        - { id: b, text: Overlapping CIDR ranges }",
      "choice.option.duplicate",
      "items[4].payload.options[2].id",
    ],
    [
      "a flashcard from an unknown row",
      "    from: r1",
      "    from: r9",
      "flashcard.from.unknown",
      "items[6].from",
    ],
    [
      "a bridge question testing a beat",
      "    bridge: azure\n    tests: m1",
      "    bridge: azure\n    tests: b1",
      "practice.bridge.tests",
      "items[5].tests",
    ],
    [
      "a bridge question for an undeclared bridge",
      "    bridge: azure\n    tests: m1",
      "    bridge: gcp\n    tests: m1",
      "practice.bridge.undeclared",
      "items[5].bridge",
    ],
  ])("reports %s", async (_name, from, to, code, field) => {
    const found = withCode(await editVpc(from, to), code);
    expect(found).toEqual([
      expect.objectContaining({ file: VPC, field: expect.stringContaining(field) }),
    ]);
    expect(found[0]?.line).toBeTypeOf("number");
  });

  it("reports a malformed payload with its exact field", async () => {
    const found = withCode(
      await editVpc(
        "        - { id: b, text: It spans every region in the account }\n",
        "        - { id: b }\n",
      ),
      "practice.payload",
    );
    expect(found).toEqual([expect.objectContaining({ field: "items[0].payload.options[1].text" })]);
  });

  it("reports a layer with only one follow-up", async () => {
    const found = withCode(
      await editVpc(
        "    level: L1\n    tests: b3",
        "    level: L1\n    tests: b3\n    retired: true",
      ),
      "layer.followups.missing",
    );
    expect(found).toEqual([
      expect.objectContaining({ file: "nodes/vpc-basics/L1.md", field: "followUps" }),
    ]);
  });

  it("does not count bridge questions towards the pool", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      VPC,
      "    level: L0\n    tests: b1",
      "    level: L0\n    tests: b1\n    retired: true",
    );
    const found = withCode(await run(files), "layer.followups.missing");
    expect(found).toEqual([expect.objectContaining({ file: "nodes/vpc-basics/L0.md" })]);
    expect(found[0]?.message).toContain("1");
  });

  it("reports a scenario on a concept node", async () => {
    const files = await paperRigFiles("aws-mini");
    const scenario = (files[BOSS] ?? "").replace("items:\n", "");
    const found = withCode(
      await run({ ...files, [VPC]: `${files[VPC]}${scenario}` }),
      "scenario.node",
    );
    expect(found).toEqual([expect.objectContaining({ file: VPC })]);
  });

  it("reports pass points over the rubric total", async () => {
    const found = withCode(
      await editVpc("passPoints: 3", "passPoints: 5", BOSS),
      "scenario.rubric.pass",
    );
    expect(found).toEqual([
      expect.objectContaining({ file: BOSS, field: "items[0].payload.rubric.passPoints" }),
    ]);
  });

  it("warns when a boss of an authored track has no scenario", async () => {
    const files = await paperRigFiles("aws-mini");
    delete files[BOSS];
    const found = withCode(await run(files), "boss.scenarios.missing");
    expect(found).toEqual([
      expect.objectContaining({
        severity: "warning",
        file: "curriculum.yaml",
        field: "tracks[1].nodes[2]",
      }),
    ]);
    expect(found[0]?.message).toContain("compute-boss");
  });

  it("reports a duplicate item id across two nodes", async () => {
    const found = withCode(
      await editVpc(
        "- id: q-",
        "- id: q-vpc-range\n    kind: choice\n    role: follow_up\n    level: L0\n    tests: b2\n    payload: { prompt: p, options: [{ id: a, text: a }, { id: b, text: b }], answer: [a], explanation: e }\n  - id: q-",
        SUBNETS,
      ),
      "id.duplicate",
    );
    // Reported on whichever copy loads second, naming the other file.
    expect(found).toHaveLength(1);
    const [first] = found;
    expect([VPC, SUBNETS]).toContain(first?.file);
    expect(first?.message).toContain(first?.file === VPC ? SUBNETS : VPC);
  });

  it.each(["q-vpc-region", "q-vpc-default-old", "sc-web-fleet"])(
    "rejects an alias matching the item's own, retired or another node's id (%s)",
    async (id) => {
      const found = withCode(await editVpc("[q-vpc-intro-region]", `[${id}]`), "id.alias.conflict");
      expect(found).toEqual([
        expect.objectContaining({
          severity: "error",
          file: VPC,
          field: "items[0].formerly[0]",
          line: 7,
          message: expect.stringContaining(id),
        }),
      ]);
    },
  );

  it("keeps a retired id reserved", async () => {
    const found = withCode(
      await editVpc(
        "- id: q-",
        "- id: q-vpc-default-old\n    kind: choice\n    role: follow_up\n    level: L0\n    tests: b2\n    payload: { prompt: p, options: [{ id: a, text: a }, { id: b, text: b }], answer: [a], explanation: e }\n  - id: q-",
        SUBNETS,
      ),
      "id.duplicate",
    );
    expect(found[0]?.message).toContain("retired ids stay reserved");
  });

  it("marks reviewable items from their kind", async () => {
    const { result } = await check(await paperRigFiles("aws-mini"));
    const items = [...(result.rig?.content.values() ?? [])].flatMap((c) => c.practice);
    expect(items.find((i) => i.id === "fc-vpc")?.reviewable).toBe(true);
    expect(items.find((i) => i.id === "sc-web-fleet")?.reviewable).toBe(false);
  });
});
