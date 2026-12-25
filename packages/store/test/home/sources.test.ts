import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ensureHome, type HomeContext, readConfig } from "../../src/home/config.js";
import { addSourceFolder } from "../../src/home/sources.js";

let base: string;
let home: HomeContext;
let notes: string;
const now = () => Date.parse("2026-12-25T10:00:00.000Z");
const add = (id: string, path: string) => addSourceFolder(home, { id, path }, now);
const sources = async () => (await readConfig(home.home.path)).sources;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "learn-rig-sources-")));
  home = await ensureHome({ env: { LEARN_RIG_HOME: join(base, "home") }, homedir: base });
  notes = join(base, "My notes");
  await mkdir(notes);
});
afterEach(() => rm(base, { recursive: true, force: true }));

it("adds a folder with its real path", async () => {
  expect(await add("my-notes", join(notes, "..", "My notes"))).toEqual({
    status: "added",
    id: "my-notes",
    root: notes,
  });
  expect(await sources()).toEqual({
    "my-notes": { type: "local", root: notes, addedAt: "2026-12-25T10:00:00.000Z" },
  });
});

it("keeps what is there: the same folder again is fine, another one is refused", async () => {
  await add("my-notes", notes);
  const before = await sources();
  for (const id of ["my-notes", "another-name"])
    expect(await add(id, notes)).toEqual({ status: "already_added", id: "my-notes", root: notes });
  const other = join(base, "other");
  await mkdir(other);
  expect(await add("my-notes", other)).toEqual({ status: "id_taken" });
  expect(await sources()).toEqual(before);
});

it.each<[string, () => string]>([
  ["not_absolute", () => "My notes"],
  ["not_absolute", () => "../notes"],
  ["missing", () => join(base, "gone")],
  ["not_a_folder", () => join(base, "file.md")],
  ["too_wide", () => home.home.path],
  ["too_wide", () => home.layout.creating],
  ["too_wide", () => base],
  ["too_wide", () => parse(base).root],
])("refuses a folder: %s", async (status, path) => {
  await writeFile(join(base, "file.md"), "x");
  expect(await add("my-notes", path())).toEqual({ status });
  expect(await sources()).toEqual({});
});
