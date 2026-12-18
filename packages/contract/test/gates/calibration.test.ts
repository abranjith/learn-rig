import { describe, expect, it } from "vitest";
import { check, edit, paperRigFiles, type RigFiles } from "../helpers/rig-files.js";

const FILE = "calibration/sc-three-tier-network.yaml";

async function calibrationDiagnostics(files: RigFiles) {
  const { diagnostics } = await check(files);
  return diagnostics.filter(
    (d) => d.code.startsWith("calibration.") || d.file.startsWith("calibration/"),
  );
}

describe("calibration files (Rig Contract 1.2)", () => {
  it("loads the paper rigs' calibration files with no diagnostics", async () => {
    for (const name of ["aws-mini", "swimming-mini"]) {
      const { result, diagnostics } = await check(await paperRigFiles(name));
      expect(result.rig?.calibration).toHaveLength(1);
      expect(result.rig?.calibration[0]?.cases.map((c) => c.id)).toEqual([
        "strong",
        "partial",
        "weak",
      ]);
      expect(diagnostics.filter((d) => d.file.startsWith("calibration/"))).toEqual([]);
    }
  });

  it("a rig without calibration files has an empty list", async () => {
    const { result } = await check(await paperRigFiles("spanish-mini"));
    expect(result.rig?.calibration).toEqual([]);
  });

  it.each<[string, (files: RigFiles) => RigFiles, string, string]>([
    [
      "an unknown scenario",
      (f) => edit(f, FILE, "scenario: sc-three-tier-network", "scenario: sc-nope"),
      "calibration.scenario.unknown",
      "scenario",
    ],
    [
      "a non-scenario item",
      (f) => edit(f, FILE, "scenario: sc-three-tier-network", "scenario: q-vpc-region"),
      "calibration.scenario.unknown",
      "scenario",
    ],
    [
      "a retired scenario",
      (f) =>
        edit(
          f,
          "nodes/networking-boss/practice.yaml",
          "    role: scenario\n",
          "    role: scenario\n    retired: true\n",
        ),
      "calibration.scenario.retired",
      "scenario",
    ],
    [
      "a missing answer section",
      (f) => edit(f, FILE, '      failure: ""\n', ""),
      "calibration.answer.sections",
      "cases[2].answer",
    ],
    [
      "an extra answer section",
      (f) => edit(f, FILE, '      failure: ""\n', '      failure: ""\n      costs: none\n'),
      "calibration.answer.sections",
      "cases[2].answer",
    ],
    [
      "an unknown met property",
      (f) => edit(f, FILE, "met: [private-tiers, two-zones]", "met: [private-tiers, nope]"),
      "calibration.met.unknown",
      "cases[1].met[1]",
    ],
    [
      "a duplicate case id",
      (f) => edit(f, FILE, "  - id: weak", "  - id: strong"),
      "calibration.case.duplicate",
      "cases[2].id",
    ],
  ])("%s is a warning", async (_name, mutate, code, field) => {
    const found = await calibrationDiagnostics(mutate(await paperRigFiles("aws-mini")));
    const match = found.filter((d) => d.code === code);
    expect(match).toHaveLength(1);
    expect(match[0]).toMatchObject({ severity: "warning", file: FILE, field });
  });

  it("warns when the file name does not match the scenario", async () => {
    const files = await paperRigFiles("aws-mini");
    const text = files[FILE] ?? "";
    const { [FILE]: _, ...rest } = files;
    const found = await calibrationDiagnostics({ ...rest, "calibration/networking.yaml": text });
    expect(found.map((d) => [d.code, d.severity])).toEqual([["calibration.file.name", "warning"]]);
  });

  it("turns a YAML or schema problem into a warning and skips the file", async () => {
    const files = await paperRigFiles("aws-mini");
    const broken = { ...files, [FILE]: "scenario: [\n" };
    const { result, diagnostics } = await check(broken);
    expect(result.rig?.calibration).toEqual([]);
    const own = diagnostics.filter((d) => d.file === FILE);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((d) => d.severity === "warning" && d.code.startsWith("calibration."))).toBe(
      true,
    );

    const noCases = await check({
      ...files,
      [FILE]: "scenario: sc-three-tier-network\ncases: []\n",
    });
    expect(noCases.result.rig?.calibration).toEqual([]);
    expect(noCases.diagnostics.filter((d) => d.file === FILE).map((d) => d.severity)).toContain(
      "warning",
    );
  });

  it("warns about a stray file in the calibration folder", async () => {
    const files = { ...(await paperRigFiles("aws-mini")), "calibration/notes.txt": "x" };
    const { diagnostics } = await check(files);
    expect(diagnostics.filter((d) => d.file === "calibration/notes.txt")).toEqual([
      expect.objectContaining({ code: "file.unexpected", severity: "warning" }),
    ]);
  });

  it("never turns a rig with a broken calibration file into an invalid rig", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      FILE,
      "met: [private-tiers, two-zones]",
      "met: [nope]",
    );
    const { diagnostics } = await check(files);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });
});
