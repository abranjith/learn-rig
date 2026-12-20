// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authoredLevels, bridgeAddOp, planBridge } from "../../src/ops/bridge-add.js";
import { appendToTopLevelList } from "../../src/ops/manifest-edit.js";
import { getOp } from "../../src/ops/registry.js";
import { PipelineError } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const add = (args: Record<string, unknown>) =>
  runJob(bridgeAddOp, temp.rigDir, args, {}, testEnv(temp, dirs));
const manifest = () => readFileSync(join(temp.rigDir, "rig.yaml"), "utf8");

describe("rig bridge add", { timeout: 60_000 }, () => {
  it("is registered and does not need an approved curriculum (D7)", () => {
    expect(getOp("bridge-add")).toBe(bridgeAddOp);
    expect(bridgeAddOp.requiresApproved).toBe(false);
  });

  it("declares the bridge and queues a phase per authored level, in one commit", async () => {
    const before = manifest();
    const result = await add({ bridge: "gcp", label: "Google Cloud" });
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect(result.tasks[0]?.scope).toBe("bridge:gcp");
    const after = manifest();
    // Only the two blocks are inserted: removing them gives back the original bytes.
    const inserted = after
      .replace("  - id: gcp\n    label: Google Cloud\n    familiar: Google Cloud\n", "")
      .replace(
        / {2}- id: bridge-gcp-l0\n[\s\S]*?bridgesOnly: true\n {2}- id: bridge-gcp-l1\n[\s\S]*?bridgesOnly: true\n/,
        "",
      );
    expect(inserted).toBe(before);
    expect(after).toContain(
      "  - id: azure\n    label: Azure\n    familiar: Microsoft Azure networking and compute services\n  - id: gcp\n    label: Google Cloud\n    familiar: Google Cloud\n",
    );
    expect(after).toContain(
      "  - id: bridge-gcp-l0\n    title: Google Cloud bridge, L0\n    op: author\n    args:\n      level: L0\n      bridgesOnly: true\n",
    );
    expect(after).toContain("  - id: bridge-gcp-l1\n");
    expect(after).toContain("    args: { level: L0 }\n");
    const message = await temp.git("log", "-1", "--format=%B");
    expect(message).toContain("rig bridge-add: declare bridge gcp");
    expect(message).toContain("Rig-Scope: bridge:gcp");

    const loaded = await loadRig(await createFsReader(temp.rigDir));
    expect(loaded.rig).toBeDefined();
    if (loaded.rig !== undefined) {
      const errors = [...loaded.diagnostics, ...validateRig(loaded.rig)].filter(
        (d) => d.severity === "error",
      );
      expect(errors).toEqual([]);
      expect(loaded.rig.manifest.bridges.map((b) => b.id)).toEqual(["azure", "gcp"]);
    }
  });

  it("adding the same bridge twice exits 2", async () => {
    await add({ bridge: "gcp", label: "Google Cloud" });
    const error = await add({ bridge: "gcp", label: "Google Cloud" }).catch((c: unknown) => c);
    expect(error).toBeInstanceOf(PipelineError);
    expect((error as PipelineError).exitCode).toBe(2);
    expect((error as PipelineError).message).toContain("bridge `gcp` is already declared");
  });

  it.each([
    ["an invalid id", { bridge: "Google Cloud", label: "G" }],
    ["a label over 64 characters", { bridge: "gcp", label: "x".repeat(65) }],
    ["a missing label", { bridge: "gcp" }],
  ])("%s exits 2", async (_name, args) => {
    const error = await add(args).catch((c: unknown) => c);
    expect((error as PipelineError).exitCode).toBe(2);
  });

  it("a taken phase id gets -2", async () => {
    const path = join(temp.rigDir, "rig.yaml");
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace(
        "  - id: l0-all\n",
        "  - id: bridge-gcp-l0\n    title: Earlier\n    op: author\n    args: { level: L0 }\n  - id: l0-all\n",
      ),
    );
    await temp.git("commit", "-qam", "phase");
    await add({ bridge: "gcp", label: "Google Cloud" });
    expect(manifest()).toContain("  - id: bridge-gcp-l0-2\n    title: Google Cloud bridge, L0\n");
  });

  it("works on a proposed curriculum", async () => {
    const path = join(temp.rigDir, "curriculum.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: approved", "status: proposed"));
    await temp.git("commit", "-qam", "propose");
    const result = await add({ bridge: "gcp", label: "Google Cloud", familiar: "GCP services" });
    expect(result.exitCode).toBe(0);
    expect(manifest()).toContain("    label: Google Cloud\n    familiar: GCP services\n");
  });

  it("--dry-run writes nothing and lists the phases", async () => {
    const before = await snapshot(temp.rigDir);
    const result = await dryRunJob(
      bridgeAddOp,
      temp.rigDir,
      { bridge: "gcp", label: "Google Cloud" },
      {},
      testEnv(temp, dirs),
    );
    expect(result.notes).toEqual([
      'would declare bridge gcp (label "Google Cloud", familiar "Google Cloud")',
      "queued phase bridge-gcp-l0: Google Cloud bridge, L0",
      "queued phase bridge-gcp-l1: Google Cloud bridge, L1",
    ]);
    expect(await snapshot(temp.rigDir)).toEqual(before);
  });
});

describe("planBridge", () => {
  it("queues no phase for a rig with no layers", async () => {
    const files = fixtureFiles("aws-mini");
    const bare: Record<string, string> = {};
    for (const [path, text] of Object.entries(files)) {
      if (!/\/L\d\.md$/.test(path)) {
        bare[path] = text;
      }
    }
    const rig = await rigFrom(bare);
    expect(authoredLevels(rig)).toEqual([]);
    expect(planBridge(rig, { bridge: "gcp", label: "G" }).phases).toEqual([]);
  });

  it("ignores layers of retired nodes", async () => {
    const files = fixtureFiles("aws-mini");
    const rig = await rigFrom(files, {
      "curriculum.yaml": (files["curriculum.yaml"] ?? "").replace(
        "      - id: vpc-basics\n",
        "      - id: vpc-basics\n        retired: true\n",
      ),
    });
    expect(authoredLevels(rig)).toEqual([0]);
  });
});

describe("appendToTopLevelList", () => {
  it("appends to a block list and keeps every other byte", () => {
    const text = "# c\na: 1\nlist:\n  - x: 1 # keep\nb: { c: 2 }\n";
    expect(appendToTopLevelList(text, "list", [{ x: 2 }])).toBe(
      "# c\na: 1\nlist:\n  - x: 1 # keep\n  - x: 2\nb: { c: 2 }\n",
    );
  });

  it("rewrites an empty or flow list as a block list", () => {
    expect(appendToTopLevelList("list: []\nb: 1\n", "list", [{ x: 2 }])).toBe(
      "list:\n  - x: 2\nb: 1\n",
    );
    expect(appendToTopLevelList("list: [{ x: 1 }]\nb: 1\n", "list", [{ x: 2 }])).toBe(
      "list:\n  - x: 1\n  - x: 2\nb: 1\n",
    );
  });

  it("adds a missing key at the end", () => {
    expect(appendToTopLevelList("a: 1", "list", ["x"])).toBe("a: 1\nlist:\n  - x\n");
  });

  it("does nothing for no items, and refuses a non-list", () => {
    expect(appendToTopLevelList("a: 1\n", "list", [])).toBe("a: 1\n");
    expect(() => appendToTopLevelList("list: 3\n", "list", ["x"])).toThrow(/not a list/);
    expect(() => appendToTopLevelList("- 1\n", "list", ["x"])).toThrow(/mapping/);
  });
});
