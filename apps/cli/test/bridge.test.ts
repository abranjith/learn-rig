// @module-tag git
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitRig } from "./helpers/git-rig.js";
import { rig } from "./helpers/io.js";

describe("rig bridge add", { timeout: 60_000 }, () => {
  it("declares the bridge and prints the queued phases", async () => {
    const repo = await gitRig("aws-mini");
    const result = await rig(["bridge", "add", repo.rigDir, "gcp", "--label", "Google Cloud"], {
      env: repo.env,
    });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("queued phase bridge-gcp-l0: Google Cloud bridge, L0");
    expect(readFileSync(join(repo.rigDir, "rig.yaml"), "utf8")).toContain("  - id: gcp\n");
    expect(await repo.git("log", "-1", "--format=%B")).toContain("Rig-Op: bridge-add");
  });

  it("a duplicate bridge or a missing label exits 2", async () => {
    const repo = await gitRig("aws-mini");
    const dup = await rig(["bridge", "add", repo.rigDir, "azure", "--label", "Azure"], {
      env: repo.env,
    });
    expect(dup.code).toBe(2);
    expect(dup.err).toContain("bridge `azure` is already declared");
    const missing = await rig(["bridge", "add", repo.rigDir, "gcp"], { env: repo.env });
    expect(missing.code).toBe(2);
  });

  it("--dry-run writes nothing", async () => {
    const repo = await gitRig("aws-mini");
    const head = await repo.git("rev-parse", "HEAD");
    const result = await rig(
      ["bridge", "add", repo.rigDir, "gcp", "--label", "Google Cloud", "--dry-run"],
      { env: repo.env },
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain("would declare bridge gcp");
    expect(await repo.git("rev-parse", "HEAD")).toBe(head);
  });
});
