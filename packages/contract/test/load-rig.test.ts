import { describe, expect, it } from "vitest";
import { createMemoryReader, loadRig, MAX_FILE_BYTES } from "../src/index.js";
import { check, edit, paperRigFiles, withCode } from "./helpers/rig-files.js";

describe("loadRig", () => {
  it("loads aws-mini with every part typed", async () => {
    const { result } = await check(await paperRigFiles("aws-mini"));
    const rig = result.rig;
    expect(result.compatibility).toBe("compatible");
    expect(result.diagnostics).toEqual([]);
    expect(rig?.curriculum?.tracks.map((t) => t.id)).toEqual(["networking", "compute"]);
    const vpc = rig?.content.get("vpc-basics");
    expect(vpc?.layers.map((l) => l.level)).toEqual([0, 1]);
    expect(vpc?.overlays.map((o) => o.bridge)).toEqual(["azure"]);
    expect(vpc?.practice.length).toBeGreaterThan(3);
    expect(vpc?.sources.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    expect(vpc?.layers[0]?.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(vpc?.layers[0]?.beatCount).toBe(3);
    expect(vpc?.layers[0]?.uncitedBeatCount).toBe(0);
  });

  it("stops after the manifest when the contract range excludes this version", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      "rig.yaml",
      "contract: ^1.3.0",
      "contract: ^2.0.0",
    );
    const result = await loadRig(createMemoryReader(files));
    expect(result.rig).toBeUndefined();
    expect(result.compatibility).toBe("incompatible");
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "contract.incompatible",
        file: "rig.yaml",
        field: "contract",
        line: 2,
      }),
    ]);
  });

  it("returns no rig when the manifest cannot be parsed", async () => {
    const result = await loadRig(createMemoryReader({ "rig.yaml": "a: [\n" }));
    expect(result.rig).toBeUndefined();
    expect(result.compatibility).toBe("unknown");
    expect(result.diagnostics[0]?.code).toBe("yaml.syntax");
  });

  it("reports a missing manifest", async () => {
    const result = await loadRig(createMemoryReader({ "README.md": "x" }));
    expect(result.rig).toBeUndefined();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "manifest.missing" })]);
  });

  it("reports a missing curriculum but still returns the rig", async () => {
    const files = await paperRigFiles("aws-mini");
    delete files["curriculum.yaml"];
    const { result, diagnostics } = await check(files);
    expect(result.rig?.curriculum).toBeUndefined();
    expect(withCode(diagnostics, "curriculum.missing")).toHaveLength(1);
  });

  it("marks the rig incompatible when a declared kind version is unsupported", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      "rig.yaml",
      "analogy: ^1.0.0",
      "analogy: ^2.0.0",
    );
    const { result, diagnostics } = await check(files);
    expect(result.compatibility).toBe("incompatible");
    expect(withCode(diagnostics, "kind.version.unsupported")).toEqual([
      expect.objectContaining({ file: "rig.yaml", field: "kinds.analogy" }),
    ]);
  });

  it("skips oversized files with an error", async () => {
    const files = {
      ...(await paperRigFiles("aws-mini")),
      "nodes/vpc-basics/L1.md": "x".repeat(MAX_FILE_BYTES + 1),
    };
    const { result, diagnostics } = await check(files);
    expect(withCode(diagnostics, "file.too-large")).toEqual([
      expect.objectContaining({ file: "nodes/vpc-basics/L1.md" }),
    ]);
    expect(result.rig?.content.get("vpc-basics")?.layers.map((l) => l.level)).toEqual([0]);
  });

  it("warns about unexpected files under nodes/ and proposals/, and ignores other files", async () => {
    const files = {
      ...(await paperRigFiles("aws-mini")),
      "nodes/vpc-basics/notes.txt": "x",
      "proposals/sub/x.md": "x",
      "README.md": "# hi",
      "docs/anything.md": "x",
    };
    const { diagnostics } = await check(files);
    expect(
      withCode(diagnostics, "file.unexpected")
        .map((d) => d.file)
        .sort(),
    ).toEqual(["nodes/vpc-basics/notes.txt", "proposals/sub/x.md"]);
  });

  it("rejects node folders that are not ids", async () => {
    const files = { ...(await paperRigFiles("aws-mini")), "nodes/Bad Folder/L0.md": "x" };
    const { diagnostics } = await check(files);
    expect(withCode(diagnostics, "node.folder.invalid")).toHaveLength(1);
  });

  it("propagates reader failures", async () => {
    await expect(
      loadRig({
        list: async () => ({ files: [{ path: "rig.yaml", size: 1 }], diagnostics: [] }),
        read: async () => {
          throw new Error("disk on fire");
        },
      }),
    ).rejects.toThrow("disk on fire");
  });
});
