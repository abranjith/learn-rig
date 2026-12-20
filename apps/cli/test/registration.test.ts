// @module-tag git
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { rig, tempDir } from "./helpers/io.js";

const fixture = new URL("../../../fixtures/rigs/spanish-mini/", import.meta.url);

it("adds a relative folder, resolves the id for commands and keeps the files when removed", async () => {
  const cwd = tempDir();
  const homedir = tempDir();
  const path = join(cwd, "outside");
  await cp(fixture, path, { recursive: true });
  const io = { cwd, homedir };
  expect(await rig(["add", "outside"], io)).toMatchObject({
    code: 0,
    out: expect.stringContaining("registered spanish-mini"),
    err: expect.stringContaining("--git-init"),
  });
  expect(await rig(["add", "outside"], io)).toMatchObject({
    code: 0,
    out: expect.stringContaining("already registered"),
  });
  expect(await rig(["validate", "spanish-mini"], io)).toMatchObject({ code: 0 });
  expect(await rig(["author", "spanish-mini", "--level", "L0"], io)).toMatchObject({
    code: 3,
    err: expect.stringContaining("--git-init"),
  });
  expect(await rig(["remove", "spanish-mini"], io)).toMatchObject({
    code: 0,
    out: expect.stringContaining("its files are kept"),
  });
  expect(await readFile(join(path, "rig.yaml"), "utf8")).toContain("spanish-mini");
  expect(await rig(["validate", "spanish-mini"], io)).toMatchObject({ code: 2 });
});

it("handles library and duplicate rigs and recognizes a parent worktree marker", async () => {
  const homedir = tempDir();
  const library = tempDir();
  const cwd = tempDir();
  const path = join(cwd, "external");
  await cp(fixture, path, { recursive: true });
  await writeFile(join(cwd, ".git"), "gitdir: elsewhere\n");
  const io = { cwd, homedir, env: { LEARN_RIG_LIBRARY: library } };
  expect(await rig(["add", path], io)).toMatchObject({ code: 0, err: "" });
  const duplicate = join(library, "duplicate");
  await cp(fixture, duplicate, { recursive: true });
  expect(await rig(["add", duplicate], io)).toMatchObject({
    code: 2,
    err: expect.stringContaining("already used"),
  });
  expect(await rig(["remove", path], io)).toMatchObject({ code: 0 });
  expect(await rig(["add", duplicate], io)).toMatchObject({
    code: 0,
    out: expect.stringContaining("already discovered"),
  });
  expect(await rig(["remove", "spanish-mini"], io)).toMatchObject({
    code: 2,
    err: expect.stringContaining("the library"),
  });
  expect(await rig(["add", "missing"], io)).toMatchObject({
    code: 2,
    err: expect.stringContaining("rig.yaml"),
  });
});
