import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { hashBytes } from "./lock.ts";
import { defaults, resolveBash, UsageError, updateVendoredSkill } from "./update.ts";

const options = {
  name: "visual-explainer",
  commit: "a".repeat(40),
  repository: "https://github.com/a/b.git",
};
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function setup() {
  const root = await mkdtemp(join(tmpdir(), "skills-test-"));
  roots.push(root);
  const path = join(root, "skills.lock.json");
  await writeFile(path, JSON.stringify({ lockVersion: 1, skills: {} }));
  const run = vi.fn(async (command: string, args: string[], _cwd?: string) => {
    if (command === "git") return args.includes("rev-parse") ? options.commit : "";
    const out = join(args[3] ?? "", options.name);
    await mkdir(out);
    await writeFile(join(out, "SKILL.md"), "contents");
    await writeFile(join(out, "package.json"), '{"version":"1.0.0"}');
    return "";
  });
  return { root, run, path, rename, sync: async () => {}, readTree: defaults.readTree };
}
it.each([
  { commit: "main" },
  { name: "../bad" },
  { repository: "" },
  { repository: "http://github.com/x/y.git" },
])("rejects usage before git", async (bad) => {
  const deps = await setup();
  await expect(updateVendoredSkill({ ...options, ...bad }, deps)).rejects.toBeInstanceOf(
    UsageError,
  );
  expect(deps.run).not.toHaveBeenCalled();
});
it("pins the clone, installs, locks and cleans up", async () => {
  const deps = await setup();
  await updateVendoredSkill(options, deps);
  const calls = deps.run.mock.calls;
  const checkout = calls[0]?.[1][3] ?? "";
  expect(calls.slice(0, 2)).toEqual([
    ["git", ["clone", "--no-checkout", options.repository, checkout]],
    ["git", ["-C", checkout, "checkout", "--detach", options.commit]],
  ]);
  expect(calls.at(-1)).toEqual([
    expect.any(String),
    ["install.sh", options.name, "--dest", expect.any(String)],
    checkout,
  ]);
  expect(JSON.parse(await readFile(deps.path, "utf8")).skills[options.name]).toMatchObject({
    version: "1.0.0",
    files: { "SKILL.md": hashBytes(Buffer.from("contents")) },
  });
  await expect(readdir(`${checkout}/..`)).rejects.toThrow();
  expect((await readdir(deps.root)).sort()).toEqual(["skills.lock.json", options.name]);
});
it.each(["wrong", "dirty"])("refuses %s local checkout", async (kind) => {
  const deps = await setup();
  deps.run
    .mockResolvedValueOnce(kind === "dirty" ? options.commit : "bad")
    .mockResolvedValueOnce("dirty");
  await expect(updateVendoredSkill({ ...options, source: deps.root }, deps)).rejects.toThrow(
    "clean checkout",
  );
  expect(deps.run.mock.calls.every(([cmd]) => cmd === "git")).toBe(true);
});
it.each(["link", "bytes", "swap", "sync"])("preserves originals on %s failure", async (kind) => {
  const deps = await setup();
  await updateVendoredSkill(options, deps);
  const old = await readFile(deps.path);
  const skill = join(deps.root, options.name, "SKILL.md");
  await writeFile(skill, "original");
  const fail = async () => {
    throw Error("failure");
  };
  if (kind === "link") deps.readTree = fail;
  if (kind === "bytes") deps.readTree = async () => new Map([["SKILL.md", Buffer.from([255])]]);
  if (kind === "swap")
    deps.rename = vi.fn(rename).mockImplementationOnce(rename).mockImplementationOnce(fail);
  if (kind === "sync") deps.sync = fail;
  await expect(updateVendoredSkill(options, deps)).rejects.toThrow();
  expect(await readFile(skill, "utf8")).toBe("original");
  expect(await readFile(deps.path)).toEqual(old);
  expect(await readdir(deps.root)).toHaveLength(2);
});
it("prefers overrides and Git Bash on Windows", () => {
  expect(resolveBash("custom", "win32", "")).toBe("custom");
  expect(resolveBash(undefined, "linux", "")).toBe("bash");
  expect(resolveBash(undefined, "win32", resolve("Git/mingw64/libexec/git-core"))).toBe(
    resolve("Git/bin/bash.exe"),
  );
});
