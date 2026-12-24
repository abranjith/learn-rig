import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execa } from "execa";
import { afterEach, describe, expect, it } from "vitest";
import { createFakeEnv, FAKE_CLAUDE } from "./fake.js";

let fake: ReturnType<typeof createFakeEnv> | undefined;
afterEach(() => {
  fake?.cleanup();
  fake = undefined;
});

const run = async (configPath: string, ...args: string[]) =>
  (await execa(process.execPath, [FAKE_CLAUDE, configPath, ...args], { input: "" })).stdout;

describe("the fake agent's sequence option", () => {
  it("prints one fixture per run, repeats the last, and does not count --version", async () => {
    fake = createFakeEnv();
    const first = join(fake.root, "one.jsonl");
    const second = join(fake.root, "two.jsonl");
    writeFileSync(first, '{"n":1}\n');
    writeFileSync(second, '{"n":2}\n');
    fake.setConfig({ sequence: [first, second], fixture: first });

    expect(await run(fake.configPath, "--version")).toContain("(Claude Code)");
    expect(await run(fake.configPath, "-p")).toBe('{"n":1}');
    expect(await run(fake.configPath, "--version")).toContain("(Claude Code)");
    expect(await run(fake.configPath, "-p")).toBe('{"n":2}');
    expect(await run(fake.configPath, "-p")).toBe('{"n":2}');
  });

  it("uses `fixture` when the sequence is empty", async () => {
    fake = createFakeEnv();
    const only = join(fake.root, "only.jsonl");
    writeFileSync(only, '{"only":true}\n');
    fake.setConfig({ sequence: [], fixture: only });
    expect(await run(fake.configPath, "-p")).toBe('{"only":true}');
  });
});

describe("the fake agent's outputs option", () => {
  const runIn = (cwd: string, configPath: string, ...args: string[]) =>
    execa(process.execPath, [FAKE_CLAUDE, configPath, ...args], { input: "", cwd, reject: false });

  it("writes the files of each run in order, together with its sequence", async () => {
    fake = createFakeEnv();
    const { root, configPath } = fake;
    const read = (path: string) => readFileSync(join(root, path), "utf8");
    const fixtures = ["one", "two"].map((name) => join(root, `${name}.jsonl`));
    for (const file of fixtures) writeFileSync(file, `${JSON.stringify(file)}\n`);
    fake.setConfig({
      sequence: fixtures,
      outputs: [{ "out/L0.md": "first", "sources.json": "[]" }, { "out/L0.md": "second" }],
    });

    await runIn(root, configPath, "--version");
    expect(existsSync(join(root, "out"))).toBe(false);
    expect(JSON.parse((await runIn(root, configPath, "-p")).stdout)).toBe(fixtures[0]);
    expect([read("out/L0.md"), read("sources.json")]).toEqual(["first", "[]"]);
    expect(JSON.parse((await runIn(root, configPath, "-p")).stdout)).toBe(fixtures[1]);
    expect(read("out/L0.md")).toBe("second");
    await runIn(root, configPath, "-p");
    expect(read("out/L0.md")).toBe("second");
  });

  it.each(["", "/etc/x", "C:/x", "C:x", "\\\\host\\x", "../x", "out/../../x", "out\\..\\x"])(
    "refuses the path %j and writes nothing",
    async (path) => {
      fake = createFakeEnv();
      fake.setConfig({ outputs: [{ "ok.md": "text", [path]: "text" }] });
      const result = await runIn(fake.root, fake.configPath, "-p");
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("unsafe output path");
      expect(existsSync(join(fake.root, "ok.md"))).toBe(false);
    },
  );
});
