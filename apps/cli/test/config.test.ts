import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLI_INSTALL_DIR } from "../src/home.js";
import { EXIT_CODES } from "../src/main.js";
import { rig, tempDir } from "./helpers/io.js";

function newHome() {
  const root = tempDir();
  const home = join(root, "home");
  return { root, home, env: { LEARN_RIG_HOME: home } };
}

describe("the learn-rig home", () => {
  it("is created by the first command and left alone by the second", async () => {
    const { home, env } = newHome();
    expect((await rig(["config", "path"], { env })).code).toBe(EXIT_CODES.ok);
    const tree = readdirSync(home).sort();
    expect(tree).toEqual(["cache", "config.json", "creating", "grading", "jobs", "locks", "rigs"]);
    const config = readFileSync(join(home, "config.json"), "utf8");
    expect((await rig(["config", "get"], { env })).code).toBe(EXIT_CODES.ok);
    expect(readdirSync(home).sort()).toEqual(tree);
    expect(readFileSync(join(home, "config.json"), "utf8")).toBe(config);
  });

  it.each([["--help"], ["--version"], ["config", "--help"], []])(
    "%j creates nothing",
    async (...args) => {
      const { home, env } = newHome();
      expect((await rig(args, { env })).code).toBe(EXIT_CODES.ok);
      expect(existsSync(home)).toBe(false);
    },
  );

  it("defaults to <homedir>/learn-rig", async () => {
    const homedir = tempDir();
    const { code, out } = await rig(["config", "path", "--json"], { homedir });
    expect(code).toBe(EXIT_CODES.ok);
    expect(JSON.parse(out).home).toEqual({ path: join(homedir, "learn-rig"), from: "default" });
    expect(existsSync(join(homedir, "learn-rig", "config.json"))).toBe(true);
  });

  it("refuses a relative LEARN_RIG_HOME with exit 2", async () => {
    const { code, err } = await rig(["config", "path"], { env: { LEARN_RIG_HOME: "rel/home" } });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain("LEARN_RIG_HOME must be an absolute path");
  });

  it("refuses a home inside the install folder with exit 3", async () => {
    const home = join(CLI_INSTALL_DIR, "never-created-home");
    const { code, err } = await rig(["config", "path"], { env: { LEARN_RIG_HOME: home } });
    expect(code).toBe(EXIT_CODES.precondition);
    expect(err).toContain("inside the installed rig package");
    expect(existsSync(home)).toBe(false);
  });

  it("exits 2 on an invalid config.json and leaves it byte-identical", async () => {
    const { home, env } = newHome();
    await rig(["config", "path"], { env });
    const bad = '{\n  "version": 1,\n  "library": "relative"\n}\n';
    writeFileSync(join(home, "config.json"), bad);
    for (const args of [
      ["config", "get"],
      ["config", "set", "library", join(home, "lib")],
    ]) {
      const { code, err } = await rig(args, { env });
      expect(code).toBe(EXIT_CODES.usage);
      expect(err).toContain("config.json:3 (library)");
      expect(readFileSync(join(home, "config.json"), "utf8")).toBe(bad);
    }
  });
});

describe("rig config path", () => {
  it("prints the home, config and library with their sources", async () => {
    const { root, home, env } = newHome();
    const library = join(root, "lib");
    const { code, out } = await rig(["config", "path"], {
      env: { ...env, LEARN_RIG_LIBRARY: library },
    });
    expect(code).toBe(EXIT_CODES.ok);
    expect(out).toContain(`home     ${home}  (LEARN_RIG_HOME)`);
    expect(out).toContain(`config   ${join(home, "config.json")}`);
    expect(out).toContain(`library  ${library}  (LEARN_RIG_LIBRARY)`);
  });

  it("reports the library setting", async () => {
    const { root, env } = newHome();
    const library = join(root, "elsewhere");
    await rig(["config", "set", "library", library], { env });
    const { out } = await rig(["config", "path", "--json"], { env });
    expect(JSON.parse(out).library).toEqual({ path: library, from: "setting" });
  });
});

describe("rig config set / get", () => {
  it("saves an absolute library and creates the folder", async () => {
    const { root, env } = newHome();
    const library = join(root, "my", "rigs");
    const set = await rig(["config", "set", "library", library], { env });
    expect(set.code).toBe(EXIT_CODES.ok);
    expect(set.out).toBe(`library = ${library}\n`);
    expect(statSync(library).isDirectory()).toBe(true);
    expect((await rig(["config", "get", "library"], { env })).out).toBe(`${library}\n`);
  });

  it("clears the library with an empty value", async () => {
    const { root, env } = newHome();
    await rig(["config", "set", "library", join(root, "l")], { env });
    expect((await rig(["config", "set", "library", ""], { env })).out).toBe("library cleared\n");
    expect((await rig(["config", "get", "library"], { env })).out).toBe("");
    expect((await rig(["config", "get", "library", "--json"], { env })).out).toBe(
      '{"key":"library","value":null}\n',
    );
  });

  it("refuses a relative library with exit 2", async () => {
    const { env } = newHome();
    const { code, err } = await rig(["config", "set", "library", "some/rigs"], { env });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain("library must be an absolute path");
  });

  it("sets the agent to a known adapter and refuses others", async () => {
    const { env } = newHome();
    expect((await rig(["config", "set", "agent", "claude-code"], { env })).code).toBe(0);
    expect((await rig(["config", "get", "agent"], { env })).out).toBe("claude-code\n");
    const bad = await rig(["config", "set", "agent", "nope"], { env });
    expect(bad.code).toBe(EXIT_CODES.usage);
    expect(bad.err).toContain("known agents: claude-code");
  });

  it.each([["get"], ["set"]])("an unknown key for %s exits 2 and lists the keys", async (verb) => {
    const { env } = newHome();
    const args = verb === "get" ? ["config", "get", "colour"] : ["config", "set", "colour", "red"];
    const { code, err } = await rig(args, { env });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain("valid settings: library, agent");
  });

  it("prints the whole config as JSON", async () => {
    const { env } = newHome();
    const { code, out } = await rig(["config", "get"], { env });
    expect(code).toBe(EXIT_CODES.ok);
    expect(JSON.parse(out)).toEqual({
      version: 1,
      roots: [],
      rigs: [],
      sources: {},
      settings: {},
    });
  });
});
