import { cpSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXIT_CODES } from "../src/main.js";
import { rig, tempDir } from "./helpers/io.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const swimmingMini = join(repoRoot, "fixtures", "rigs", "swimming-mini");

function setup() {
  const root = tempDir();
  const home = join(root, "home");
  const notes = join(root, "notes");
  mkdirSync(notes);
  return { root, home, notes, env: { LEARN_RIG_HOME: home } };
}

describe("rig sources add|list|remove", () => {
  it("adds, lists and removes a local source", async () => {
    const { notes, env, root } = setup();
    const added = await rig(["sources", "add", "coaching-notes", "--local", "notes"], {
      env,
      cwd: root,
    });
    expect(added.code).toBe(EXIT_CODES.ok);
    expect(added.out).toBe(`added coaching-notes  local  ${realpathSync(notes)}\n`);

    const list = await rig(["sources", "list"], { env });
    expect(list.out).toBe(`coaching-notes  local  ${realpathSync(notes)}\n`);
    const json = JSON.parse((await rig(["sources", "list", "--json"], { env })).out);
    expect(json["coaching-notes"]).toMatchObject({ type: "local", root: realpathSync(notes) });

    const removed = await rig(["sources", "remove", "coaching-notes"], { env });
    expect(removed.code).toBe(EXIT_CODES.ok);
    expect((await rig(["sources", "list"], { env })).out).toContain("no sources registered");
  });

  it("refuses a duplicate id unless --replace is given", async () => {
    const { notes, env } = setup();
    await rig(["sources", "add", "n", "--local", notes], { env });
    const dup = await rig(["sources", "add", "n", "--local", notes], { env });
    expect(dup.code).toBe(EXIT_CODES.usage);
    expect(dup.err).toContain("already exists; pass --replace");
    const replaced = await rig(["sources", "add", "n", "--local", notes, "--replace"], { env });
    expect(replaced.code).toBe(EXIT_CODES.ok);
    expect(replaced.out).toMatch(/^replaced n {2}local/);
  });

  it("never prints MCP secrets", async () => {
    const { home, env } = setup();
    const add = await rig(
      [
        "sources",
        "add",
        "docs",
        "--mcp-command",
        "docs-mcp",
        "--arg",
        "--stdio",
        "--env",
        "TOKEN=secret-value-1",
        "--read-tool",
        "search_docs",
      ],
      { env },
    );
    expect(add.code).toBe(EXIT_CODES.ok);
    expect(add.out).toContain("env TOKEN=<redacted>");
    expect(add.out).toContain("read tools: search_docs");
    for (const args of [
      ["sources", "list"],
      ["sources", "list", "--json"],
      ["config", "get"],
    ]) {
      const { out } = await rig(args, { env });
      expect(out).not.toContain("secret-value-1");
      expect(out).toContain("TOKEN");
    }
    // The secret is stored for the agent and the recorder, in config.json only.
    expect(readFileSync(join(home, "config.json"), "utf8")).toContain("secret-value-1");
  });

  it("adds an http MCP source with redacted headers", async () => {
    const { env } = setup();
    const add = await rig(
      ["sources", "add", "api", "--mcp-url", "https://mcp.example.com/x", "--header", "Auth=abc"],
      { env },
    );
    expect(add.code).toBe(EXIT_CODES.ok);
    expect(add.out).toContain("header Auth=<redacted>");
    expect(add.out).not.toContain("abc");
  });

  it.each([
    [["--local", "missing-folder"], "no such folder"],
    [[], "exactly one of"],
    [["--local", ".", "--mcp-command", "x"], "exactly one of"],
    [["--local", ".", "--env", "A=b"], "MCP sources only"],
    [["--mcp-command", "x", "--env", "novalue"], "KEY=VALUE"],
    [["--mcp-url", "http://remote.example.com/mcp"], "url must be https"],
    [["--mcp-url", "https://x.example.com", "--arg", "a"], "--mcp-command only"],
    [["--mcp-command", "x", "--header", "A=b"], "--mcp-url only"],
  ])("refuses %j with exit 2", async (flags, message) => {
    const { env, root } = setup();
    const { code, err } = await rig(["sources", "add", "s", ...flags], { env, cwd: root });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain(message);
  });

  it("refuses an id that is not a content id", async () => {
    const { env, notes } = setup();
    const { code, err } = await rig(["sources", "add", "My Notes", "--local", notes], { env });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain("not a valid source id");
  });

  it("removing an unknown id exits 2", async () => {
    const { env } = setup();
    const { code, err } = await rig(["sources", "remove", "nope"], { env });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain('no source named "nope"');
  });

  it("warns, without refusing, when a library rig names the removed source", async () => {
    const { home, notes, env } = setup();
    await rig(["config", "path"], { env });
    cpSync(swimmingMini, join(home, "rigs", "swimming-mini"), { recursive: true });
    await rig(["sources", "add", "coaching-notes", "--local", notes], { env });
    const { code, err } = await rig(["sources", "remove", "coaching-notes"], { env });
    expect(code).toBe(EXIT_CODES.ok);
    expect(err).toContain("warning: rig swimming-mini");
    expect(err).toContain('names source "coaching-notes"');
  });
});
