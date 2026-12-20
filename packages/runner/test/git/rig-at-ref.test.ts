// @module-tag git
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execa } from "execa";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGitRefReader, findRepoRoot, resolveCommit, rigPathInRepo } from "../../src/index.js";

let temp: string;

const git = (cwd: string, ...args: string[]) =>
  execa(
    "git",
    [
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.autocrlf=false",
      ...args,
    ],
    {
      cwd,
    },
  );

async function repoWith(files: Record<string, string>): Promise<string> {
  const repo = join(temp, "repo");
  for (const [path, text] of Object.entries(files)) {
    const full = join(repo, ...path.split("/"));
    await mkdir(join(full, ".."), { recursive: true });
    await writeFile(full, text);
  }
  await git(repo, "init", "-q");
  await git(repo, "add", ".");
  await git(repo, "commit", "-q", "-m", "first");
  return realpath(repo);
}

beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "learn-rig-git-"));
});

afterEach(async () => {
  await rm(temp, { recursive: true, force: true });
});

describe("findRepoRoot", () => {
  it("finds the top of the repository from a subfolder", async () => {
    const repo = await repoWith({ "rigs/a/rig.yaml": "x\n" });
    expect(await findRepoRoot(join(repo, "rigs", "a"))).toBe(repo);
  });
});

describe("resolveCommit", () => {
  it("resolves HEAD and branch names to a commit id", async () => {
    const repo = await repoWith({ "rig.yaml": "x\n" });
    const head = await resolveCommit(repo, "HEAD");
    expect(head).toMatch(/^[0-9a-f]{40,64}$/);
  });

  it.each(["--output=x", "-h", "", "a\nb", "no-such-ref"])("returns null for %j", async (ref) => {
    const repo = await repoWith({ "rig.yaml": "x\n" });
    expect(await resolveCommit(repo, ref)).toBeNull();
  });
});

describe("createGitRefReader", () => {
  it("reads a rig in a subfolder of a parent repository as it was at a commit", async () => {
    const repo = await repoWith({
      "README.md": "parent project\n",
      "rigs/a/rig.yaml": "id: a\n",
      "rigs/a/nodes/n/L0.md": "old body\n",
      "rigs/ab/rig.yaml": "other rig\n",
    });
    const commit = (await resolveCommit(repo, "HEAD")) ?? "";
    await writeFile(join(repo, "rigs", "a", "nodes", "n", "L0.md"), "new\n");
    const rigPath = await rigPathInRepo(repo, join(repo, "rigs", "a"));
    expect(rigPath).toBe("rigs/a");
    const reader = createGitRefReader({ repoRoot: repo, rigPath, commit });
    const listing = await reader.list();
    expect(listing.files).toEqual([
      { path: "nodes/n/L0.md", size: 9 },
      { path: "rig.yaml", size: 6 },
    ]);
    expect(await reader.read("nodes/n/L0.md")).toBe("old body\n");
  });

  it("reads a rig at the repository root", async () => {
    const repo = await repoWith({ "rig.yaml": "id: a\n", "nodes/n/L0.md": "x\n" });
    const commit = (await resolveCommit(repo, "HEAD")) ?? "";
    const reader = createGitRefReader({
      repoRoot: repo,
      rigPath: await rigPathInRepo(repo, repo),
      commit,
    });
    expect((await reader.list()).files.map((f) => f.path)).toEqual(["nodes/n/L0.md", "rig.yaml"]);
  });

  it("reads every listed file exactly, from one batch", async () => {
    const files = {
      "rig.yaml": "id: a\n",
      "nodes/n/L0.md": "\uFEFFbom and CRLF\r\nline two\r\n",
      "nodes/n/L1.md": "ünïcödé — ✓\n",
      "nodes/n/empty.md": "",
      "nodes/m/same.md": "id: a\n",
    };
    const repo = await repoWith(files);
    const commit = (await resolveCommit(repo, "HEAD")) ?? "";
    const reader = createGitRefReader({ repoRoot: repo, rigPath: "", commit });
    const listing = await reader.list();
    expect(listing.files).toHaveLength(5);
    for (const [path, text] of Object.entries(files)) {
      expect(await reader.read(path)).toBe(text);
    }
    // A second read of a file is served from git again, not from a stale batch.
    expect(await reader.read("nodes/n/L1.md")).toBe(files["nodes/n/L1.md"]);
  });

  it("reads a file it did not list on its own", async () => {
    const repo = await repoWith({ "rig.yaml": "id: a\n", "notes.md": "x\n" });
    const commit = (await resolveCommit(repo, "HEAD")) ?? "";
    const reader = createGitRefReader({ repoRoot: repo, rigPath: "", commit });
    expect(await reader.read("notes.md")).toBe("x\n");
  });

  it("refuses paths that escape the rig and fails clearly for missing files", async () => {
    const repo = await repoWith({ "rig.yaml": "x\n" });
    const commit = (await resolveCommit(repo, "HEAD")) ?? "";
    const reader = createGitRefReader({ repoRoot: repo, rigPath: "", commit });
    await expect(reader.read("../x")).rejects.toThrow("not a rig-relative path");
    await expect(reader.read("missing.md")).rejects.toThrow("cannot read missing.md");
  });
});
