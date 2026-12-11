import { describe, expect, it } from "vitest";
import { checkSubprocess } from "./subprocess.ts";

const SRC = "packages/runner/src/git.ts";
const check = (text: string, path = SRC) => checkSubprocess([{ path, text }]);

describe("checkSubprocess", () => {
  it.each([
    'await execa("git", ["status"]);',
    'await execa("git", ["commit", "-m", message], { cwd });',
    "const total = `${a}${b}`;",
    "const pattern = `^${body}$`;",
    'const text = "use shell: true never";',
    'const opts = { shellPath: "/bin/sh" };',
  ])("allows %s", (text) => {
    expect(check(text)).toEqual([]);
  });

  it.each([
    ['execa("git status", { shell: true });', "shell: true"],
    ["execa(cmd, args, { shell : true })", "shell : true"],
    ['execa("git", [], { shell: "/bin/bash" });', 'shell: "'],
    ['await execaCommand("git status");', "execaCommand"],
    ['execaCommandSync("ls");', "execaCommandSync"],
    ["await $`git status`;", "$`"],
    ["await execa`git status`;", "execa`"],
    ['const cp = require("child_process");', 'require("child_process")'],
    ["const cp = await import('node:child_process');", "import('node:child_process')"],
  ])("flags %s", (text, match) => {
    const violations = check(text);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.match).toBe(match);
    expect(violations[0]?.message).toContain("argument array");
  });

  it("ignores rule text inside comments", () => {
    expect(check("// never pass shell: true\n/* execaCommand is banned */")).toEqual([]);
  });

  it("reports the right line", () => {
    expect(check("a\nb\nexeca('x', { shell: true })")[0]?.line).toBe(3);
  });

  it.each(["apps/cli/src/main.ts", "apps/server/src/jobs.tsx", "scripts/checks/cli.ts"])(
    "scans %s",
    (path) => {
      expect(check("execaCommand('x')", path)).toHaveLength(1);
    },
  );

  it.each([
    "packages/runner/test/git.test.ts",
    "packages/runner/src/git.test.ts",
    "scripts/checks/subprocess.test.ts",
    "docs/guide.md",
    "packages/runner/README.md",
  ])("skips %s", (path) => {
    expect(check("execaCommand('x')", path)).toEqual([]);
  });
});
