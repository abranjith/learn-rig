import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFsReader, findRigRoot } from "../../src/node/index.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "learn-rig-fs-reader-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function tryLink(target: string, path: string, type: "file" | "dir"): Promise<boolean> {
  try {
    await symlink(target, path, type === "dir" ? "junction" : "file");
    return true;
  } catch {
    return false; // Windows without developer mode refuses symlinks.
  }
}

describe("createFsReader", () => {
  it("lists rig-relative forward-slash paths with sizes, skipping .git and node_modules", async () => {
    const rig = join(dir, "rig");
    await mkdir(join(rig, "nodes", "a"), { recursive: true });
    await mkdir(join(rig, ".git"), { recursive: true });
    await mkdir(join(rig, "node_modules", "x"), { recursive: true });
    await writeFile(join(rig, "rig.yaml"), "id: x\n");
    await writeFile(join(rig, "nodes", "a", "L0.md"), "hello");
    await writeFile(join(rig, ".git", "HEAD"), "ref");
    await writeFile(join(rig, "node_modules", "x", "i.js"), "x");
    const reader = await createFsReader(rig);
    const listing = await reader.list();
    expect(listing.files).toEqual([
      { path: "nodes/a/L0.md", size: 5 },
      { path: "rig.yaml", size: 6 },
    ]);
    expect(await reader.read("nodes/a/L0.md")).toBe("hello");
  });

  it("refuses paths that are not rig-relative", async () => {
    await writeFile(join(dir, "rig.yaml"), "x");
    const reader = await createFsReader(dir);
    await expect(reader.read("../secret")).rejects.toThrow("not a rig-relative path");
    await expect(reader.read("a\\b")).rejects.toThrow("not a rig-relative path");
    await expect(reader.read(join(dir, "rig.yaml"))).rejects.toThrow("not a rig-relative path");
  });

  it("skips a link that points outside the rig", async (ctx) => {
    const rig = join(dir, "rig");
    await mkdir(rig);
    await writeFile(join(dir, "secret.txt"), "secret");
    await writeFile(join(rig, "rig.yaml"), "x");
    if (!(await tryLink(join(dir, "secret.txt"), join(rig, "leak.md"), "file"))) {
      ctx.skip();
    }
    const reader = await createFsReader(rig);
    const listing = await reader.list();
    expect(listing.files.map((f) => f.path)).toEqual(["rig.yaml"]);
    expect(listing.diagnostics).toEqual([
      expect.objectContaining({ code: "file.outside-rig", file: "leak.md" }),
    ]);
    await expect(reader.read("leak.md")).rejects.toThrow("outside the rig folder");
  });

  it("does not follow linked folders", async (ctx) => {
    const rig = join(dir, "rig");
    await mkdir(join(rig, "real"), { recursive: true });
    await writeFile(join(rig, "real", "a.md"), "x");
    if (!(await tryLink(join(rig, "real"), join(rig, "loop"), "dir"))) {
      ctx.skip();
    }
    const listing = await (await createFsReader(rig)).list();
    expect(listing.files.map((f) => f.path)).toEqual(["real/a.md"]);
  });
});

describe("findRigRoot", () => {
  it("accepts the rig folder or its rig.yaml, and nothing else", async () => {
    await mkdir(join(dir, "rig", "nodes"), { recursive: true });
    await writeFile(join(dir, "rig", "rig.yaml"), "x");
    expect(await findRigRoot(join(dir, "rig"))).toBe(join(dir, "rig"));
    expect(await findRigRoot(join(dir, "rig", "rig.yaml"))).toBe(join(dir, "rig"));
    expect(await findRigRoot(join(dir, "rig", "nodes"))).toBeUndefined();
    expect(await findRigRoot(dir)).toBeUndefined();
    expect(await findRigRoot(join(dir, "missing"))).toBeUndefined();
  });
});
