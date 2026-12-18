import { writeFileSync } from "node:fs";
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
