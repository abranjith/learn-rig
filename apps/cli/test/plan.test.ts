// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { coursePlanSchema } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { plain } from "../src/plan-print.js";
import { gitRig, looseRig } from "./helpers/git-rig.js";
import { rig } from "./helpers/io.js";

const FIXTURES = fileURLToPath(new URL("../../../fixtures/rigs/", import.meta.url));
const change = (dir: string, file: string, from: string | RegExp, to: string) => {
  const path = join(dir, file);
  const text = readFileSync(path, "utf8");
  const next = text.replace(from, to);
  expect(next).not.toBe(text);
  writeFileSync(path, next);
};

describe("rig plan", { timeout: 60_000 }, () => {
  it("shows a researched course", async () => {
    const result = await rig(["plan", join(FIXTURES, "aws-mini")]);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toMatchSnapshot();
  });

  it("shows a course without sources, and how to find them", async () => {
    const { rigDir } = looseRig("swimming-mini");
    const result = await rig(["plan", rigDir]);
    expect(result.code).toBe(0);
    expect(result.out).toContain(`No sources yet. To find them, run rig research ${rigDir}\n`);
    expect(result.out).not.toContain("Needs your attention");
    expect(result.out).toContain("Build order");
  });

  it("--json prints the plan", async () => {
    const result = await rig(["plan", join(FIXTURES, "aws-mini"), "--json"]);
    expect(coursePlanSchema.parse(JSON.parse(result.out))).toMatchObject({ id: "aws-mini" });
  });

  it("shows a proposed course, and an approved one with a waiting change", async () => {
    const { rigDir } = looseRig("aws-mini");
    change(rigDir, "curriculum.yaml", "status: approved", "status: proposed");
    expect((await rig(["plan", rigDir])).out).toContain("\nProposed: 2 chapters");
    change(rigDir, "curriculum.yaml", "status: proposed", "status: approved");
    const text = readFileSync(join(rigDir, "curriculum.yaml"), "utf8").trimEnd();
    writeFileSync(
      join(rigDir, "curriculum.yaml"),
      `${text}\npendingChangeSet:\n  note: a better name\n  changes:\n    - { type: rename, id: instance-basics, newId: servers, title: Servers }\n`,
    );
    const pending = await rig(["plan", rigDir]);
    expect(pending.err).toBe("");
    expect(pending.out).toContain(
      `A change to the topics is waiting. To apply it, run rig approve ${rigDir}`,
    );
  });

  it("exits 1 with the problems of files that don't load", async () => {
    const { rigDir } = looseRig("swimming-mini");
    change(rigDir, "curriculum.yaml", "status: approved", "status: maybe");
    const result = await rig(["plan", rigDir]);
    expect(result.code).toBe(1);
    expect(result.out).toBe("");
    expect(result.err).toContain("curriculum.yaml:1");
  });

  it("never prints control characters from a page title", async () => {
    const { rigDir } = looseRig("aws-mini");
    change(
      rigDir,
      "nodes/vpc-basics/sources.yaml",
      "title: What is Amazon VPC?",
      'title: "Nice\\u001b[31m title\\u202e"',
    );
    const { out } = await rig(["plan", rigDir]);
    expect(out).toContain("Nice [31m title [");
    expect(plain("a\u0007\n\u200bb")).toBe("a b");
  });
});

describe("rig approve on a researched course", { timeout: 60_000 }, () => {
  async function approve(edit: (dir: string) => void = () => {}) {
    const repo = await gitRig("aws-mini");
    change(repo.rigDir, "curriculum.yaml", "status: approved", "status: proposed");
    edit(repo.rigDir);
    await repo.git("commit", "-qam", "propose");
    return rig(["approve", repo.rigDir], { env: repo.env });
  }

  it("warns about planned sites the course may not read yet", async () => {
    const result = await approve();
    expect(result.code).toBe(0);
    expect(result.out).toContain("Warning: lessons can't read these planned sites yet");
    expect(result.out).toContain("\n  www.example.org\n");
    expect(result.out).not.toContain("\n  docs.aws.amazon.com\n");
  });

  it("says nothing when every planned site is approved", async () => {
    const result = await approve((dir) =>
      change(dir, "rig.yaml", "learn.microsoft.com]", "learn.microsoft.com, example.org]"),
    );
    expect(result.code).toBe(0);
    expect(result.out).not.toContain("Warning");
  });
});
