// @module-tag git
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  commitTask,
  GitCommitError,
  headCommit,
  inspectRepo,
  isRigRelativePath,
  type Repo,
  repoPath,
  restorePaths,
  statusPaths,
} from "../../src/git/repo.js";
import { runGit } from "../../src/git/run.js";
import { parseTrailers } from "../../src/git/trailers.js";
import { withRepoLock } from "../../src/locks/repo-lock.js";
import { LAYOUTS, makeTempRig, type TempRig } from "../helpers/temp-repo.js";

const rigs: TempRig[] = [];
async function temp(...args: Parameters<typeof makeTempRig>): Promise<TempRig> {
  const rig = await makeTempRig(...args);
  rigs.push(rig);
  return rig;
}
afterEach(async () => {
  for (const rig of rigs.splice(0)) {
    await rig.cleanup();
  }
});

async function repoOf(rig: TempRig): Promise<Repo> {
  const inspection = await inspectRepo(rig.rigDir, { env: rig.env });
  if (inspection.repo === undefined) {
    throw new Error(`no repo: ${JSON.stringify(inspection.problems)}`);
  }
  return inspection.repo;
}

const codes = async (rig: TempRig) =>
  (await inspectRepo(rig.rigDir, { env: rig.env })).problems.map((problem) => problem.code);

const TRAILERS = {
  "Rig-Op": "test-pool",
  "Rig-Op-Version": "1.0.0",
  "Rig-Job": "J1",
  "Rig-Scope": "node:x",
};

describe("inspectRepo", () => {
  it.each(LAYOUTS)("a clean committed rig has no problems (%s)", async (layout) => {
    const rig = await temp("aws-mini", { layout });
    const inspection = await inspectRepo(rig.rigDir, { env: rig.env });
    expect(inspection.problems).toEqual([]);
    expect(inspection.repo?.repoRoot).toBe(rig.repoRoot);
    expect(inspection.repo?.rigPath).toBe(layout === "parent-repo" ? "rigs/aws-mini" : "");
    expect(inspection.head?.branch).toBe("main");
    expect(inspection.head?.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(inspection.repo?.gitCommonDir).toBe(join(rig.repoRoot, ".git"));
  });

  it("a rig outside any repository → not_in_repo", async () => {
    const rig = await temp("aws-mini", { repo: false });
    const inspection = await inspectRepo(rig.rigDir, { env: rig.env });
    // The temp folder may sit inside a repository on some machines; only check when it does not.
    if (inspection.repo === undefined) {
      expect(inspection.problems.map((p) => p.code)).toEqual(["not_in_repo"]);
      expect(inspection.problems[0]?.message).toContain("--git-init");
    }
  });

  it("a detached HEAD", async () => {
    const rig = await temp("aws-mini");
    await rig.git("checkout", "-q", "--detach");
    expect(await codes(rig)).toContain("detached_head");
  });

  it("a merge in progress", async () => {
    const rig = await temp("aws-mini");
    await rig.git("checkout", "-q", "-b", "side");
    await writeFile(join(rig.rigDir, "notes.txt"), "side\n");
    await rig.git("add", "-A");
    await rig.git("commit", "-q", "-m", "side");
    await rig.git("checkout", "-q", "main");
    await writeFile(join(rig.rigDir, "notes.txt"), "main\n");
    await rig.git("add", "-A");
    await rig.git("commit", "-q", "-m", "main");
    await runGit(rig.repoRoot, ["merge", "side"], { env: rig.env });
    expect(await codes(rig)).toContain("operation_in_progress");
  });

  it("a missing identity", async () => {
    const rig = await temp("aws-mini", { identity: false });
    const inspection = await inspectRepo(rig.rigDir, { env: rig.env });
    expect(inspection.problems.map((p) => p.code)).toEqual(["no_identity"]);
    expect(inspection.problems[0]?.message).toContain("git config --global user.name");
  });

  it("an ignored rig folder", async () => {
    const rig = await temp("aws-mini", { layout: "parent-repo", commit: false });
    await writeFile(join(rig.repoRoot, ".gitignore"), "rigs/\n");
    await rig.git("add", "-A");
    await rig.git("commit", "-q", "-m", "init");
    expect(await codes(rig)).toEqual(["rig_ignored"]);
  });

  it("a changed file and an untracked file in the rig", async () => {
    const rig = await temp("aws-mini", { layout: "parent-repo" });
    await writeFile(join(rig.rigDir, "rig.yaml"), "changed\n", { flag: "a" });
    await writeFile(join(rig.rigDir, "nodes", "new.txt"), "x\n");
    const inspection = await inspectRepo(rig.rigDir, { env: rig.env });
    expect(inspection.problems.map((p) => p.code)).toEqual(["rig_dirty"]);
    expect(inspection.problems[0]?.message).toContain("rigs/aws-mini/rig.yaml");
    expect(inspection.problems[0]?.message).toContain("rigs/aws-mini/nodes/new.txt");
  });

  it("lists at most 10 dirty paths", async () => {
    const rig = await temp("aws-mini");
    for (let index = 0; index < 12; index += 1) {
      await writeFile(join(rig.rigDir, `f${index}.txt`), "x\n");
    }
    const message = (await inspectRepo(rig.rigDir, { env: rig.env })).problems[0]?.message ?? "";
    expect(message).toContain("and 2 more");
  });

  it("a dirty file outside the rig path is not a problem", async () => {
    const rig = await temp("aws-mini", { layout: "parent-repo" });
    await writeFile(join(rig.repoRoot, "README.md"), "edited\n");
    await writeFile(join(rig.repoRoot, "src", "new.txt"), "new\n");
    expect(await codes(rig)).toEqual([]);
  });

  it("an unborn branch is allowed", async () => {
    const rig = await temp("aws-mini", { commit: false });
    const inspection = await inspectRepo(rig.rigDir, { env: rig.env });
    expect(inspection.head).toEqual({ branch: "main", commit: null });
    // The uncommitted rig files themselves make it dirty.
    expect(inspection.problems.map((p) => p.code)).toEqual(["rig_dirty"]);
  });
});

describe("path helpers", () => {
  it.each([
    ["nodes/a/L0.md", true],
    ["rig.yaml", true],
    ["../x", false],
    ["nodes/../../x", false],
    ["/abs", false],
    ["C:/x", false],
    ["a\\b", false],
    [".git/config", false],
    ["nodes/.git/x", false],
    ["a//b", false],
    ["", false],
  ])("isRigRelativePath(%j) is %s", (path, expected) => {
    expect(isRigRelativePath(path)).toBe(expected);
  });

  it("maps rig paths to repo paths", () => {
    const base = { repoRoot: "/r", gitCommonDir: "/r/.git" };
    expect(repoPath({ ...base, rigPath: "" }, "rig.yaml")).toBe("rig.yaml");
    expect(repoPath({ ...base, rigPath: "rigs/a" }, "rig.yaml")).toBe("rigs/a/rig.yaml");
  });
});

describe("commitTask", () => {
  it.each(LAYOUTS)("commits only the rig paths with trailers (%s)", async (layout) => {
    const rig = await temp("aws-mini", { layout });
    const repo = await repoOf(rig);
    const before = await headCommit(repo);
    await writeFile(join(rig.rigDir, "nodes", "vpc-basics", "extra.md"), "new\n");
    const sha = await commitTask(repo, {
      paths: ["nodes/vpc-basics/extra.md"],
      subject: "rig test-pool: node:vpc-basics",
      trailers: TRAILERS,
    });
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(sha).not.toBe(before);
    const files = await rig.git("show", "--name-only", "--format=", "HEAD");
    expect(files.trim()).toBe(repoPath(repo, "nodes/vpc-basics/extra.md"));
    const block = await rig.git("log", "-1", "--format=%(trailers:only,unfold)");
    expect(parseTrailers(block)).toEqual(TRAILERS);
    expect(await rig.git("log", "-1", "--format=%s")).toBe("rig test-pool: node:vpc-basics");
    expect(await statusPaths(repo)).toEqual([]);
  });

  it("leaves a file the user staged outside the rig staged and out of the commit", async () => {
    const rig = await temp("aws-mini", { layout: "parent-repo" });
    const repo = await repoOf(rig);
    await writeFile(join(rig.repoRoot, "src", "app.txt"), "user's work\n");
    await rig.git("add", "src/app.txt");
    await writeFile(join(rig.rigDir, "nodes", "vpc-basics", "extra.md"), "new\n");
    await commitTask(repo, {
      paths: ["nodes/vpc-basics/extra.md"],
      subject: "s",
      trailers: TRAILERS,
    });
    expect((await rig.git("show", "--name-only", "--format=", "HEAD")).trim()).toBe(
      "rigs/aws-mini/nodes/vpc-basics/extra.md",
    );
    expect(await rig.git("diff", "--cached", "--name-only")).toBe("src/app.txt");
  });

  it("commits on an unborn branch", async () => {
    const rig = await temp("aws-mini", { commit: false });
    const repo = await repoOf(rig);
    const sha = await commitTask(repo, {
      paths: ["rig.yaml"],
      subject: "first",
      trailers: TRAILERS,
    });
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect((await rig.git("show", "--name-only", "--format=", "HEAD")).trim()).toBe("rig.yaml");
    // The rest of the rig is still uncommitted and untracked.
    expect((await statusPaths(repo)).length).toBeGreaterThan(0);
  });

  it("commits a deletion", async () => {
    const rig = await temp("aws-mini");
    const repo = await repoOf(rig);
    const path = "nodes/vpc-basics/L0.md";
    await rm(join(rig.rigDir, path));
    const sha = await commitTask(repo, { paths: [path], subject: "delete", trailers: TRAILERS });
    expect(sha).not.toBeNull();
    expect(await rig.git("show", "--name-status", "--format=", "HEAD")).toContain(`D\t${path}`);
  });

  it("returns null when the paths hold no change", async () => {
    const rig = await temp("aws-mini");
    const repo = await repoOf(rig);
    const head = await headCommit(repo);
    expect(
      await commitTask(repo, {
        paths: ["rig.yaml", "nodes/none/x.md"],
        subject: "s",
        trailers: TRAILERS,
      }),
    ).toBeNull();
    expect(await headCommit(repo)).toBe(head);
  });

  it("treats glob characters in paths literally", async () => {
    const rig = await temp("aws-mini");
    const repo = await repoOf(rig);
    await writeFile(join(rig.rigDir, "a.txt"), "a\n");
    await writeFile(join(rig.rigDir, "b.txt"), "b\n");
    // `*.txt` names no file, so nothing is committed and the real files stay untracked.
    expect(
      await commitTask(repo, { paths: ["*.txt"], subject: "s", trailers: TRAILERS }),
    ).toBeNull();
    expect((await statusPaths(repo)).sort()).toEqual(["a.txt", "b.txt"]);
  });

  it.each(["../outside.txt", "/etc/passwd", ".git/config", "a\\b"])(
    "refuses %s before git runs",
    async (path) => {
      const rig = await temp("aws-mini");
      const repo = await repoOf(rig);
      await expect(
        commitTask(repo, { paths: [path], subject: "s", trailers: TRAILERS }),
      ).rejects.toThrow(GitCommitError);
    },
  );

  it("a failing pre-commit hook fails the task and restorePaths leaves the rig clean", async () => {
    const rig = await temp("aws-mini", { layout: "parent-repo" });
    const repo = await repoOf(rig);
    const hooks = join(rig.repoRoot, ".git", "hooks");
    await mkdir(hooks, { recursive: true });
    await writeFile(join(hooks, "pre-commit"), "#!/bin/sh\necho 'hook says no' >&2\nexit 1\n", {
      mode: 0o755,
    });
    const head = await headCommit(repo);
    const changed = "nodes/vpc-basics/L0.md";
    const added = "nodes/brand-new/L0.md";
    const original = await readFile(join(rig.rigDir, changed), "utf8");
    await writeFile(join(rig.rigDir, changed), "rewritten\n");
    await mkdir(join(rig.rigDir, "nodes", "brand-new"), { recursive: true });
    await writeFile(join(rig.rigDir, added), "new\n");
    await expect(
      commitTask(repo, { paths: [changed, added], subject: "s", trailers: TRAILERS }),
    ).rejects.toThrow(/hook says no/);
    expect(await headCommit(repo)).toBe(head);
    await restorePaths(repo, [changed, added]);
    expect(await statusPaths(repo)).toEqual([]);
    expect(await readFile(join(rig.rigDir, changed), "utf8")).toBe(original);
    await expect(readFile(join(rig.rigDir, added), "utf8")).rejects.toThrow();
  });

  it("two concurrent commits in one repository are serialized and keep their own files", async () => {
    const rig = await temp("aws-mini");
    const repo = await repoOf(rig);
    const info = { jobId: "J1", op: "test", startedAt: new Date().toISOString() };
    await writeFile(join(rig.rigDir, "nodes", "vpc-basics", "a.md"), "a\n");
    await writeFile(join(rig.rigDir, "nodes", "instance-basics", "b.md"), "b\n");
    const [a, b] = await Promise.all([
      withRepoLock(repo.gitCommonDir, info, () =>
        commitTask(repo, { paths: ["nodes/vpc-basics/a.md"], subject: "a", trailers: TRAILERS }),
      ),
      withRepoLock(repo.gitCommonDir, info, () =>
        commitTask(repo, {
          paths: ["nodes/instance-basics/b.md"],
          subject: "b",
          trailers: TRAILERS,
        }),
      ),
    ]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect((await rig.git("show", "--name-only", "--format=", a ?? "")).trim()).toBe(
      "nodes/vpc-basics/a.md",
    );
    expect((await rig.git("show", "--name-only", "--format=", b ?? "")).trim()).toBe(
      "nodes/instance-basics/b.md",
    );
    expect(await rig.git("rev-list", "--count", "HEAD")).toBe("3");
  });
});

describe("restorePaths", () => {
  it("does nothing for an empty list and restores a deletion", async () => {
    const rig = await temp("aws-mini");
    const repo = await repoOf(rig);
    await restorePaths(repo, []);
    await rm(join(rig.rigDir, "rig.yaml"));
    await restorePaths(repo, ["rig.yaml"]);
    expect(await statusPaths(repo)).toEqual([]);
  });

  it("works on an unborn branch", async () => {
    const rig = await temp("aws-mini", { commit: false });
    const repo = await repoOf(rig);
    await writeFile(join(rig.rigDir, "extra.md"), "x\n");
    await restorePaths(repo, ["extra.md"]);
    await expect(readFile(join(rig.rigDir, "extra.md"))).rejects.toThrow();
  });
});
