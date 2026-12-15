import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hashSourceText } from "@learn-rig/runner";
import { expect, it } from "vitest";
import { looseRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

it("checks a loose rig with no home and reports a missing registered source", async () => {
  const fixture = looseRig();
  const homedir = tempDir();
  const stdout = await rig(
    ["refresh", fixture.rigDir, "--node", "side-breathing", "--check-only"],
    { homedir },
  );
  expect(stdout).toMatchObject({
    code: 0,
    out: expect.stringContaining("checked 1 sources: 0 unchanged, 0 changed, 1 unreadable"),
  });
  expect(stdout.out).toContain("not_allowed");
  expect(await readdir(homedir)).toEqual([]);
  expect(await readdir(fixture.rigDir)).not.toContain(".git");
});

it("reports unchanged and edited local files without writing the rig or home", async () => {
  const fixture = looseRig();
  const homedir = tempDir();
  const local = tempDir();
  await mkdir(join(local, "freestyle"));
  const file = join(local, "freestyle", "breathing.md");
  const records = join(fixture.rigDir, "nodes", "side-breathing", "sources.yaml");
  const text = "Keep a regular cadence.\n";
  await writeFile(file, text);
  const manifest = (await readFile(records, "utf8")).replace(
    /sha256:[0-9a-f]{64}/,
    await hashSourceText(text),
  );
  await writeFile(records, manifest);
  const io = { homedir, env: fixture.env };
  expect((await rig(["sources", "add", "coaching-notes", "--local", local], io)).code).toBe(0);
  const dirs = await readdir(homedir, { recursive: true });
  const args = ["refresh", fixture.rigDir, "--node", "side-breathing", "--check-only", "--json"];
  const same = await rig(args, io);
  expect(same.code).toBe(0);
  expect(JSON.parse(same.out)).toMatchObject({ checked: 1, unchanged: 1, changed: [] });
  await writeFile(file, "Keep a steady cadence throughout the exercise.\n");
  const changed = await rig(args, io);
  expect(changed.code).toBe(0);
  expect(JSON.parse(changed.out)).toMatchObject({
    checked: 1,
    unchanged: 0,
    changed: [{ recordId: "n1" }],
    affected: [{ node: "side-breathing", levels: ["L0"], overlays: [] }],
  });
  expect(await readdir(homedir, { recursive: true })).toEqual(dirs);
  expect(await readFile(records, "utf8")).toBe(manifest);
});
