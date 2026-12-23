// @module-tag git
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  initRigRepository,
  isRigFile,
  previewRigFiles,
  strayFilesMessage,
} from "../../src/git/init.js";
import { notInRepoMessage } from "../../src/git/repo.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";

const temps: TempRig[] = [];
afterEach(async () => {
  for (const temp of temps.splice(0)) {
    await temp.cleanup();
  }
});

async function looseRig(options: { identity?: boolean } = {}): Promise<TempRig> {
  const temp = await makeTempRig("swimming-mini", { repo: false, ...options });
  temps.push(temp);
  return temp;
}

describe("isRigFile and the messages", () => {
  it.each([
    ["rig.yaml", true],
    ["curriculum.yaml", true],
    ["research.yaml", true],
    ["README.md", true],
    ["LICENSE", true],
    [".gitignore", true],
    ["nodes/a/L0.md", true],
    ["nodes/a/L3.md", true],
    ["nodes/a/practice.yaml", true],
    ["nodes/a/sources.yaml", true],
    ["nodes/a/bridges/azure.md", true],
    ["proposals/practice-log.md", true],
    ["calibration/sc-open-water.yaml", true],
    ["calibration/notes.md", false],
    ["calibration/deep/sc.yaml", false],
    ["nodes/a/draft.tmp", false],
    ["nodes/a/L10.md", false],
    ["nodes/a/bridges/x/y.md", false],
    ["nodes/L0.md", false],
    ["proposals/x.yaml", false],
    ["proposals/a/b.md", false],
    ["notes.txt", false],
    ["nodesx/a", false],
    ["docs/readme.md", false],
  ])("%s → %s", (path, expected) => {
    expect(isRigFile(path)).toBe(expected);
  });

  it("lists at most 20 stray paths", () => {
    const stray = Array.from({ length: 23 }, (_, i) => `f${i}`);
    const message = strayFilesMessage("/r", stray);
    expect(message).toContain("f19");
    expect(message).not.toContain("f20,");
    expect(message).toContain("(and 3 more)");
    expect(message).toContain(".gitignore");
  });

  it("the not-in-a-repository message names the flag and the setting", () => {
    const message = notInRepoMessage("/r");
    expect(message).toContain("is not inside a git repository");
    expect(message).toContain("--git-init");
    expect(message).toContain("rig config set git-init always");
  });
});

describe("initRigRepository", { timeout: 30_000 }, () => {
  it("commits every rig file in one commit with git-init trailers", async () => {
    const temp = await looseRig();
    const result = await initRigRepository(temp.rigDir, {
      commitExisting: true,
      env: temp.env,
      jobId: "01JF0000000000000000000000",
      rigId: "swimming-mini",
    });
    expect(result.commit).toMatch(/^[0-9a-f]{40}$/);
    const git = (...args: string[]) => temp.git("-C", temp.rigDir, ...args);
    expect((await git("rev-list", "--count", "HEAD")).trim()).toBe("1");
    const message = await git("log", "-1", "--format=%B");
    expect(message).toContain("rig git-init: swimming-mini");
    expect(message).toContain("Rig-Op: git-init");
    expect(message).toContain("Rig-Op-Version: 1.0.0");
    expect(message).toContain("Rig-Job: 01JF0000000000000000000000");
    expect(message).toContain("Rig-Scope: rig");
    expect((await git("status", "--porcelain")).trim()).toBe("");
    expect(result.files).toContain("rig.yaml");
  });

  it("for an empty folder only runs git init", async () => {
    const temp = await looseRig();
    const dir = join(temp.root, "empty");
    mkdirSync(dir);
    const result = await initRigRepository(dir, { commitExisting: false, env: temp.env });
    expect(result).toMatchObject({ commit: null, files: [] });
    expect(existsSync(join(dir, ".git"))).toBe(true);
  });

  it("refuses stray files with exit 2 and removes the new .git", async () => {
    const temp = await looseRig();
    writeFileSync(join(temp.rigDir, "notes.txt"), "mine");
    writeFileSync(join(temp.rigDir, "nodes", "exhale-underwater", "draft.tmp"), "x");
    const refusal = initRigRepository(temp.rigDir, { commitExisting: true, env: temp.env });
    await expect(refusal).rejects.toMatchObject({ exitCode: 2 });
    const problems = ((await refusal.catch((cause: unknown) => cause)) as { problems: string[] })
      .problems;
    expect(problems.join("\n")).toContain("nodes/exhale-underwater/draft.tmp, notes.txt");
    expect(existsSync(join(temp.rigDir, ".git"))).toBe(false);
  });

  it("accepts files the rig's .gitignore ignores", async () => {
    const temp = await looseRig();
    writeFileSync(join(temp.rigDir, "notes.txt"), "mine");
    writeFileSync(join(temp.rigDir, ".gitignore"), "notes.txt\n");
    const result = await initRigRepository(temp.rigDir, { commitExisting: true, env: temp.env });
    expect(result.files).toContain(".gitignore");
    expect(result.files).not.toContain("notes.txt");
  });

  it("without a git identity fails with exit 3 and removes the new .git", async () => {
    const temp = await looseRig({ identity: false });
    await expect(
      initRigRepository(temp.rigDir, { commitExisting: true, env: temp.env }),
    ).rejects.toMatchObject({ exitCode: 3 });
    expect(existsSync(join(temp.rigDir, ".git"))).toBe(false);
  });
});

describe("previewRigFiles", { timeout: 30_000 }, () => {
  it("lists the rig files and the stray ones without touching the folder", async () => {
    const temp = await looseRig();
    writeFileSync(join(temp.rigDir, "notes.txt"), "mine");
    const preview = await previewRigFiles(temp.rigDir, { env: temp.env, tmpDir: temp.root });
    expect(preview.files).toContain("rig.yaml");
    expect(preview.stray).toEqual(["notes.txt"]);
    expect(existsSync(join(temp.rigDir, ".git"))).toBe(false);
  });
});
