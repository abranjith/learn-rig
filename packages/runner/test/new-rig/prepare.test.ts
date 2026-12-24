// @module-tag git
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupRigFolder,
  describeFolderPlan,
  planRigFolder,
  prepareRigFolder,
} from "../../src/new-rig/prepare.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";

/** What `git --version` answers instead of the real one. */
const fakeVersion = vi.hoisted(() => ({ result: undefined as object | undefined }));
vi.mock("../../src/git/run.js", async (original) => {
  const actual = await original<typeof import("../../src/git/run.js")>();
  const runGit = async (...input: Parameters<typeof actual.runGit>) =>
    input[1][0] === "--version" && fakeVersion.result !== undefined
      ? fakeVersion.result
      : actual.runGit(...input);
  return { ...actual, runGit };
});

const temps: TempRig[] = [];
afterEach(async () => {
  for (const temp of temps.splice(0)) {
    await temp.cleanup();
  }
});

/** A temp area outside any repository (the paper rig copy is ignored), with git isolated. */
async function outside(options: { identity?: boolean } = {}): Promise<TempRig> {
  const temp = await makeTempRig("swimming-mini", { repo: false, ...options });
  temps.push(temp);
  return temp;
}

/** A temp parent repository with a committed project. */
async function parentRepo(): Promise<TempRig> {
  const temp = await makeTempRig("swimming-mini", { layout: "parent-repo" });
  temps.push(temp);
  return temp;
}

describe("planRigFolder", { timeout: 30_000 }, () => {
  it("no repository and consent `no` → exit 3 naming the flag and the setting; nothing created", async () => {
    const temp = await outside();
    const dir = join(temp.root, "library", "demo");
    const plan = await planRigFolder(dir, { gitInit: "no", env: temp.env });
    expect(plan.problems).toHaveLength(1);
    expect(plan.problems[0]).toMatchObject({ exitCode: 3, code: "git_consent" });
    expect(plan.problems[0]?.message).toContain("--git-init");
    expect(plan.problems[0]?.message).toContain("rig config set git-init always");
    expect(existsSync(join(temp.root, "library"))).toBe(false);
  });

  it("no repository and consent `yes` → create and init", async () => {
    const temp = await outside();
    const dir = join(temp.root, "library", "demo");
    const plan = await planRigFolder(dir, { gitInit: "yes", env: temp.env });
    expect(plan).toMatchObject({
      createFolder: true,
      gitInit: true,
      needsConsent: false,
      problems: [],
      rigPath: "",
    });
    expect(describeFolderPlan(plan)).toEqual([
      `would create ${dir}`,
      `would run git init in ${dir}`,
    ]);
  });

  it("no repository and consent `ask` → the caller must ask", async () => {
    const temp = await outside();
    const plan = await planRigFolder(join(temp.root, "demo"), { gitInit: "ask", env: temp.env });
    expect(plan).toMatchObject({ needsConsent: true, gitInit: false, problems: [] });
  });

  it.each(["yes", "no", "ask"] as const)(
    "an empty folder inside a repository → no init, whatever the consent (%s)",
    async (gitInit) => {
      const temp = await parentRepo();
      const dir = join(temp.repoRoot, "rigs", "demo");
      mkdirSync(dir);
      const plan = await planRigFolder(dir, { gitInit, env: temp.env, flagGiven: true });
      expect(plan).toMatchObject({
        createFolder: false,
        gitInit: false,
        needsConsent: false,
        problems: [],
        repoRoot: temp.repoRoot,
        rigPath: "rigs/demo",
      });
      expect(plan.notes).toEqual(
        gitInit === "yes"
          ? [`already inside the repository ${temp.repoRoot}; not creating another`]
          : [],
      );
    },
  );

  it("a non-empty folder → exit 2", async () => {
    const temp = await outside();
    const plan = await planRigFolder(temp.rigDir, { gitInit: "yes", env: temp.env });
    expect(plan.problems).toEqual([
      {
        exitCode: 2,
        message: `${temp.rigDir} already exists and is not empty`,
        code: "folder_taken",
      },
    ]);
  });

  /** What a killed run leaves: a folder that holds a repository without commits. */
  async function leftover(temp: TempRig): Promise<string> {
    const dir = join(temp.root, "demo");
    mkdirSync(dir);
    await temp.git("-C", dir, "init");
    return dir;
  }

  it("a leftover .git without commits is used as it is, and stays after a failure", async () => {
    const temp = await outside();
    const dir = await leftover(temp);
    const before = readFileSync(join(dir, ".git", "HEAD"), "utf8");
    // Its repository is there already, so nobody has to agree to one.
    const plan = await planRigFolder(dir, { gitInit: "no", env: temp.env });
    expect(plan).toMatchObject({
      createFolder: false,
      gitInit: false,
      needsConsent: false,
      problems: [],
      repoRoot: dir,
      rigPath: "",
    });
    const prepared = await prepareRigFolder(plan, { env: temp.env });
    expect(prepared).toEqual({ dir, createdFolder: false, createdGit: false });
    await cleanupRigFolder(prepared, { committed: false });
    expect(readdirSync(dir)).toEqual([".git"]);
    expect(readFileSync(join(dir, ".git", "HEAD"), "utf8")).toBe(before);
  });

  it("a .git with a commit, also on another branch, is somebody's work", async () => {
    const temp = await outside();
    const dir = await leftover(temp);
    await temp.git("-C", dir, "commit", "--allow-empty", "-m", "Mine");
    const refused = { problems: [{ exitCode: 2, code: "folder_taken" }] };
    expect(await planRigFolder(dir, { gitInit: "yes", env: temp.env })).toMatchObject(refused);
    await temp.git("-C", dir, "checkout", "--orphan", "empty");
    expect(await planRigFolder(dir, { gitInit: "yes", env: temp.env })).toMatchObject(refused);
  });

  it("a .git beside another file, or a broken one, is refused", async () => {
    const temp = await outside();
    const dir = await leftover(temp);
    writeFileSync(join(dir, "notes.txt"), "mine");
    const other = join(temp.root, "broken");
    mkdirSync(join(other, ".git"), { recursive: true });
    for (const folder of [dir, other]) {
      const plan = await planRigFolder(folder, { gitInit: "yes", env: temp.env });
      expect(plan.problems).toMatchObject([{ exitCode: 2, code: "folder_taken" }]);
    }
  });

  it.each([
    [undefined, "git_missing"],
    ["git version 2.20.1", "git_old"],
  ])("git answering %s → %s", async (version, code) => {
    const temp = await outside();
    fakeVersion.result = {
      exitCode: version === undefined ? -1 : 0,
      stdout: version ?? "",
      stderr: "",
      missing: version === undefined,
    };
    try {
      const plan = await planRigFolder(join(temp.root, "demo"), { gitInit: "yes", env: temp.env });
      expect(plan.problems).toMatchObject([{ exitCode: 3, code }]);
    } finally {
      fakeVersion.result = undefined;
    }
  });

  it("a file in its place → exit 2", async () => {
    const temp = await outside();
    const file = join(temp.root, "demo");
    writeFileSync(file, "x");
    const plan = await planRigFolder(file, { gitInit: "yes", env: temp.env });
    expect(plan.problems[0]).toMatchObject({ exitCode: 2, code: "folder_taken" });
    expect(plan.problems[0]?.message).toContain("is a file");
  });

  it("no git identity → exit 3, and nothing created", async () => {
    const temp = await outside({ identity: false });
    const dir = join(temp.root, "library", "demo");
    const plan = await planRigFolder(dir, { gitInit: "yes", env: temp.env });
    expect(plan.problems).toMatchObject([{ exitCode: 3, code: "git_identity" }]);
    expect(plan.problems[0]?.message).toContain("git does not know who you are");
    expect(existsSync(join(temp.root, "library"))).toBe(false);
  });
});

describe("prepareRigFolder and cleanupRigFolder", { timeout: 30_000 }, () => {
  it("creates and inits, and cleanup removes both when nothing was committed", async () => {
    const temp = await outside();
    const dir = join(temp.root, "library", "demo");
    const plan = await planRigFolder(dir, { gitInit: "yes", env: temp.env });
    const prepared = await prepareRigFolder(plan, { env: temp.env });
    expect(prepared).toEqual({ dir, createdFolder: true, createdGit: true });
    expect(existsSync(join(dir, ".git"))).toBe(true);
    expect(await cleanupRigFolder(prepared, { committed: false })).toEqual([]);
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(join(temp.root, "library"))).toBe(true);
  });

  it("an existing empty folder keeps itself; only the .git is removed", async () => {
    const temp = await outside();
    const dir = join(temp.root, "demo");
    mkdirSync(dir);
    const prepared = await prepareRigFolder(
      await planRigFolder(dir, { gitInit: "yes", env: temp.env }),
      { env: temp.env },
    );
    expect(prepared.createdFolder).toBe(false);
    await cleanupRigFolder(prepared, { committed: false });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("a folder that is no longer empty is left alone, with a warning", async () => {
    const temp = await outside();
    const dir = join(temp.root, "demo");
    const prepared = await prepareRigFolder(
      await planRigFolder(dir, { gitInit: "yes", env: temp.env }),
      { env: temp.env },
    );
    writeFileSync(join(dir, "mine.txt"), "x");
    const warnings = await cleanupRigFolder(prepared, { committed: false });
    expect(warnings[0]).toContain("mine.txt");
    expect(existsSync(join(dir, ".git"))).toBe(true);
  });

  it("nothing is removed after a commit", async () => {
    const temp = await outside();
    const dir = join(temp.root, "demo");
    const prepared = await prepareRigFolder(
      await planRigFolder(dir, { gitInit: "yes", env: temp.env }),
      { env: temp.env },
    );
    await cleanupRigFolder(prepared, { committed: true });
    expect(existsSync(join(dir, ".git"))).toBe(true);
  });

  it("refuses a plan with problems or one that still needs consent", async () => {
    const temp = await outside();
    const ask = await planRigFolder(join(temp.root, "demo"), { gitInit: "ask", env: temp.env });
    await expect(prepareRigFolder(ask)).rejects.toThrow(/not ready/);
    expect(existsSync(join(temp.root, "demo"))).toBe(false);
  });
});
