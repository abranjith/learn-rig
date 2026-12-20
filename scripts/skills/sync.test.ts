import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { applySync, personalNotes, planSync, readTargets } from "./sync.ts";

const files = new Map([["SKILL.md", Buffer.from("a")]]);
const source = new Map([["demo", files]]);
const target = {
  dir: "test",
  managed: ["demo"],
  copies: source,
  present: new Set(["demo", "spec-feature"]),
};
it("plans only owned or requested names", () => {
  expect(planSync(source, target)).toEqual([{ name: "demo", kind: "unchanged" }]);
  expect(planSync(source, { ...target, present: new Set() })).toMatchObject([{ kind: "create" }]);
  expect(planSync(source, { ...target, managed: [] })).toMatchObject([{ kind: "conflict" }]);
  expect(planSync(new Map(), target)).toMatchObject([{ kind: "remove" }]);
  expect(
    planSync(new Map([["demo", new Map([["SKILL.md", Buffer.from("b")]])]]), target),
  ).toMatchObject([{ kind: "replace", path: "SKILL.md" }]);
});
it("protects conflicts, checks without writes and repairs changed copies", async () => {
  const root = await mkdtemp(join(tmpdir(), "lr-sync-"));
  const home = join(root, "home");
  const sync = (check = false) => applySync({ root, home, check, quiet: true });
  try {
    const src = join(root, "skills/demo"),
      copy = join(root, ".pi/skills/demo");
    await mkdir(src, { recursive: true });
    await writeFile(join(src, "SKILL.md"), "a");
    expect(await readTargets(root)).toEqual([]);
    await mkdir(copy, { recursive: true });
    await expect(sync()).rejects.toThrow("unmanaged");
    expect(await readTargets(root)).toHaveLength(1);
    await rm(copy, { recursive: true });
    expect(await sync()).toHaveLength(3);
    for (const plan of await sync()) expect(plan.actions).toMatchObject([{ kind: "unchanged" }]);
    await sync(true);
    await writeFile(join(copy, "x"), "extra");
    await expect(sync(true)).rejects.toThrow("replace");
    expect(await readFile(join(copy, "x"), "utf8")).toBe("extra");
    await sync();
    await sync(true);
    await mkdir(join(home, ".pi/agent/skills/demo"), { recursive: true });
    expect(await personalNotes(["demo", "other"], home)).toEqual([expect.stringContaining("demo")]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
