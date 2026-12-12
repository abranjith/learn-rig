import { describe, expect, it } from "vitest";
import { manifestSchema } from "../../src/index.js";
import { check, edit, errorsOf, paperRigFiles, withCode } from "../helpers/rig-files.js";

const MANIFEST = "rig.yaml";

async function manifestErrors(change: (text: string) => string) {
  const files = await paperRigFiles("aws-mini");
  const text = files[MANIFEST] ?? "";
  const { diagnostics } = await check({ ...files, [MANIFEST]: change(text) });
  return errorsOf(diagnostics).filter((d) => d.file === MANIFEST);
}

describe("manifest schema", () => {
  it("accepts the aws-mini manifest and fills defaults", async () => {
    const files = await paperRigFiles("aws-mini");
    const { result } = await check(files);
    const manifest = result.rig?.manifest;
    expect(manifest?.id).toBe("aws-mini");
    expect(manifest?.levels[0]?.wordBudget).toBe(450);
    expect(manifest?.sourcePolicy.local).toEqual([]);
    expect(manifest?.levels[1]?.analogies).toBe("none");
  });

  it("applies defaults for optional sections", () => {
    const parsed = manifestSchema.parse({
      contract: "^1.0.0",
      uuid: "72b1b4b8-a232-4270-87ad-a64eb202e625",
      id: "x",
      title: "X",
      license: "MIT",
      learner: { persona: "p" },
      levels: [{ label: "L", guidance: "g", wordBudget: 10 }],
      mentor: { name: "M", voice: "v" },
      boss: { flavor: "f" },
      sourcePolicy: {},
    });
    expect(parsed.citations).toBe("required");
    expect(parsed.kinds).toEqual({});
    expect(parsed.bridges).toEqual([]);
    expect(parsed.sourcePolicy.web).toEqual({ domains: [], search: false });
  });

  it.each([
    ["missing uuid", (t: string) => t.replace(/^uuid: .*\n/m, ""), "uuid", "schema.invalid"],
    [
      "uppercase uuid",
      (t: string) => t.replace(/^uuid: .*$/m, "uuid: 72B1B4B8-A232-4270-87AD-A64EB202E625"),
      "uuid",
      "schema.invalid",
    ],
    ["unknown top-level key", (t: string) => `${t}colour: red\n`, "colour", "schema.invalid"],
    [
      "bad accent",
      (t: string) => t.replace(/^accent: .*$/m, "accent: red"),
      "accent",
      "schema.invalid",
    ],
    [
      "zero levels",
      (t: string) => t.replace(/^levels:\n(?: {2}.*\n)+/m, "levels: []\n"),
      "levels",
      "schema.invalid",
    ],
    [
      "bad word budget",
      (t: string) => t.replace("wordBudget: 1500", "wordBudget: -1"),
      "levels[1].wordBudget",
      "schema.invalid",
    ],
    [
      "bad license",
      (t: string) => t.replace(/^license: .*$/m, 'license: ""'),
      "license",
      "schema.invalid",
    ],
  ])("rejects %s", async (_name, change, field, code) => {
    const errors = await manifestErrors(change);
    expect(errors).toEqual(expect.arrayContaining([expect.objectContaining({ field, code })]));
  });

  it("rejects six levels", async () => {
    const level = "  - label: X\n    guidance: g\n    wordBudget: 10\n";
    const errors = await manifestErrors((t) =>
      t.replace(/^levels:\n/m, `levels:\n${level.repeat(4)}`),
    );
    expect(errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: "levels" })]));
  });

  it("reports the line of the offending key", async () => {
    const errors = await manifestErrors((t) => t.replace("wordBudget: 1500", "wordBudget: -1"));
    const files = await paperRigFiles("aws-mini");
    const expected =
      (files[MANIFEST] ?? "").split("\n").findIndex((l) => l.includes("wordBudget: 1500")) + 1;
    expect(errors[0]?.line).toBe(expected);
  });

  it("reports duplicate bridge ids", async () => {
    const files = await paperRigFiles("aws-mini");
    const { diagnostics } = await check(
      edit(
        files,
        MANIFEST,
        "    familiar: Microsoft Azure networking and compute services\n",
        "    familiar: x\n  - id: azure\n    label: Again\n    familiar: y\n",
      ),
    );
    expect(withCode(diagnostics, "id.duplicate")).toEqual([
      expect.objectContaining({ file: MANIFEST, field: "bridges[1].id" }),
    ]);
  });

  it("reports phases that point at undeclared levels or unknown tracks", async () => {
    const files = await paperRigFiles("aws-mini");
    let changed = edit(
      files,
      MANIFEST,
      "args: { level: L1, tracks: [networking] }",
      "args: { level: L3, tracks: [nope] }",
    );
    changed = edit(changed, MANIFEST, "  - id: networking-bosses", "  - id: l0-all");
    const { diagnostics } = await check(changed);
    expect(diagnostics.map((d) => [d.code, d.field])).toEqual(
      expect.arrayContaining([
        ["phase.level.undeclared", "phases[1].args.level"],
        ["phase.track.unknown", "phases[1].args.tracks[0]"],
        ["id.duplicate", "phases[2].id"],
      ]),
    );
  });
});

describe("source policy (ids only)", () => {
  it.each([
    ["command", "  command: npx\n"],
    ["args", "  args: [--yes]\n"],
    ["url", "  url: https://mcp.example.com\n"],
    ["path", "  path: /home/me/notes\n"],
    ["cwd", "  cwd: /tmp\n"],
  ])("rejects a `%s` key with the ids-only message", async (key, line) => {
    const errors = await manifestErrors((t) =>
      t.replace("sourcePolicy:\n", `sourcePolicy:\n${line}`),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: "sourcePolicy.forbidden",
      field: `sourcePolicy.${key}`,
    });
    expect(errors[0]?.message).toContain("rig sources add");
    expect(errors[0]?.line).toBeGreaterThan(0);
  });

  it("rejects a nested `env` under an MCP entry", async () => {
    const errors = await manifestErrors((t) =>
      t.replace("  mcp: [aws-docs]", "  mcp:\n    - id: aws-docs\n      env: { TOKEN: x }"),
    );
    expect(errors.map((e) => e.code)).toContain("sourcePolicy.forbidden");
    expect(errors.map((e) => e.field)).toContain("sourcePolicy.mcp.0.env");
  });

  it.each([
    ["a domain with a scheme", "domains: [https://docs.aws.amazon.com, learn.microsoft.com]"],
    ["a domain with a path", "domains: [docs.aws.amazon.com/vpc, learn.microsoft.com]"],
  ])("rejects %s", async (_name, replacement) => {
    const errors = await manifestErrors((t) =>
      t.replace("domains: [docs.aws.amazon.com, learn.microsoft.com]", replacement),
    );
    expect(errors).toEqual([
      expect.objectContaining({
        code: "sourcePolicy.forbidden",
        field: "sourcePolicy.web.domains[0]",
      }),
    ]);
  });

  it("rejects an MCP id that is a path", async () => {
    const errors = await manifestErrors((t) =>
      t.replace("mcp: [aws-docs]", "mcp: [./servers/docs]"),
    );
    expect(errors).toEqual([
      expect.objectContaining({ code: "sourcePolicy.forbidden", field: "sourcePolicy.mcp[0]" }),
    ]);
  });
});
