// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitRig } from "./helpers/git-rig.js";
import { rig } from "./helpers/io.js";

const status = (dir: string, file: string) =>
  /^status: (\w+)/m.exec(readFileSync(join(dir, file), "utf8"))?.[1];

describe("rig review", () => {
  it("reviews a node in one commit with trailers", async () => {
    const repo = await gitRig("aws-mini");
    const result = await rig(["review", repo.rigDir, "--node", "vpc-basics"], { env: repo.env });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/review: committed [0-9a-f]{7}/);
    expect(status(repo.rigDir, "nodes/vpc-basics/L0.md")).toBe("reviewed");
    expect(await repo.git("rev-list", "--count", "HEAD")).toBe("2");
    expect(await repo.git("log", "-1", "--format=%B")).toContain("Rig-Op: review");
  });

  it("says when there is nothing to review and exits 0", async () => {
    const repo = await gitRig("aws-mini");
    const result = await rig(["review", repo.rigDir, "--node", "networking-overview"], {
      env: repo.env,
    });
    expect(result.code).toBe(0);
    expect(result.out).toContain("nothing to review in node:networking-overview");
  });

  it("--level and --no-bridges narrow the scope", async () => {
    const repo = await gitRig("aws-mini");
    await rig(["review", repo.rigDir, "--node", "vpc-basics", "--level", "L1"], { env: repo.env });
    expect(status(repo.rigDir, "nodes/vpc-basics/L1.md")).toBe("reviewed");
    expect(status(repo.rigDir, "nodes/vpc-basics/L0.md")).toBe("draft");
    await rig(["review", repo.rigDir, "--node", "vpc-basics", "--no-bridges"], { env: repo.env });
    expect(status(repo.rigDir, "nodes/vpc-basics/L0.md")).toBe("reviewed");
    expect(status(repo.rigDir, "nodes/vpc-basics/bridges/azure.md")).toBe("draft");
  });

  it("an unknown node or a bad level exits 2", async () => {
    const repo = await gitRig("aws-mini");
    const node = await rig(["review", repo.rigDir, "--node", "nope"], { env: repo.env });
    expect(node.code).toBe(2);
    expect(node.err).toContain('no node "nope"');
    const level = await rig(["review", repo.rigDir, "--level", "L9"], { env: repo.env });
    expect(level.code).toBe(2);
  });

  it("an unapproved rig exits 3", async () => {
    const repo = await gitRig("aws-mini");
    const path = join(repo.rigDir, "curriculum.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: approved", "status: proposed"));
    await repo.git("commit", "-qam", "propose");
    const result = await rig(["review", repo.rigDir], { env: repo.env });
    expect(result.code).toBe(3);
    expect(result.err).toContain("not approved");
  });

  it("--dry-run --json lists the files and changes nothing", async () => {
    const repo = await gitRig("aws-mini");
    const head = await repo.git("rev-parse", "HEAD");
    const result = await rig(
      ["review", repo.rigDir, "--node", "vpc-basics", "--dry-run", "--json"],
      { env: repo.env },
    );
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out).notes).toContain("would mark nodes/vpc-basics/L0.md reviewed");
    expect(await repo.git("rev-parse", "HEAD")).toBe(head);
  });
});
