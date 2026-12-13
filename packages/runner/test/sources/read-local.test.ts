import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readLocalSource } from "../../src/sources/read-local.js";

let base: string;
let root: string;
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "learn-rig-local-"));
  root = join(base, "notes");
  mkdirSync(join(root, "aws"), { recursive: true });
  mkdirSync(join(base, "outside"));
  writeFileSync(join(root, "aws", "vpc.md"), "# VPC\n");
  writeFileSync(join(root, "bad.txt"), Buffer.from([0x61, 0xff, 0xfe, 0x62]));
  writeFileSync(join(base, "outside", "secret.md"), "secret");
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe("readLocalSource", () => {
  it("reads a file inside the root", async () => {
    expect(await readLocalSource(root, "aws/vpc.md")).toEqual({ text: "# VPC\n" });
  });

  it.each([
    ["../outside/secret.md", "outside_root"],
    ["aws/../../outside/secret.md", "outside_root"],
    ["missing.md", "not_found"],
    ["aws", "not_a_file"],
    [".", "outside_root"],
    ["bad.txt", "not_utf8"],
  ])("%s → %s", async (path, code) => {
    const result = await readLocalSource(root, path);
    expect("problem" in result && result.problem.code).toBe(code);
  });

  it("refuses an absolute path", async () => {
    const result = await readLocalSource(root, join(base, "outside", "secret.md"));
    expect("problem" in result && result.problem.code).toBe("outside_root");
  });

  it("refuses a file over the size cap", async () => {
    writeFileSync(join(root, "big.md"), "x".repeat(6 * 1024 * 1024));
    const result = await readLocalSource(root, "big.md");
    expect("problem" in result && result.problem.code).toBe("too_large");
    const small = await readLocalSource(root, "aws/vpc.md", 3);
    expect("problem" in small && small.problem.code).toBe("too_large");
  });

  it("refuses a symlink (junction) that escapes the root", async () => {
    symlinkSync(join(base, "outside"), join(root, "link"), "junction");
    const result = await readLocalSource(root, "link/secret.md");
    expect("problem" in result && result.problem.code).toBe("outside_root");
  });

  it("follows a symlink that stays inside the root", async () => {
    symlinkSync(join(root, "aws"), join(root, "alias"), "junction");
    expect(await readLocalSource(root, "alias/vpc.md")).toEqual({ text: "# VPC\n" });
  });

  it("reports a missing root", async () => {
    const result = await readLocalSource(join(base, "nope"), "a.md");
    expect("problem" in result && result.problem.code).toBe("not_found");
  });
});
