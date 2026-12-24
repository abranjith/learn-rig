import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ConfigError,
  configSchemaFor,
  defaultConfig,
  ensureHome,
  HomeError,
  parseConfig,
  readConfig,
  serializeConfig,
  updateConfig,
} from "../../src/index.js";

let temp: string;

beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "learn-rig-store-"));
});

afterEach(async () => {
  await rm(temp, { recursive: true, force: true });
});

const sortedTree = async (dir: string) => (await readdir(dir, { recursive: true })).sort();

describe("ensureHome", () => {
  it("creates the layout and a default config", async () => {
    const home = join(temp, "home");
    const ctx = await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    expect(ctx.home).toEqual({ path: home, from: "env" });
    expect(ctx.library).toEqual({ path: join(home, "rigs"), from: "default" });
    expect(await sortedTree(home)).toEqual([
      "cache",
      "config.json",
      "creating",
      "grading",
      "jobs",
      "locks",
      "rigs",
    ]);
    if (process.platform !== "win32") {
      expect((await stat(join(home, "grading"))).mode & 0o777).toBe(0o700);
      expect((await stat(join(home, "creating"))).mode & 0o777).toBe(0o700);
    }
    expect(JSON.parse(await readFile(join(home, "config.json"), "utf8"))).toEqual(defaultConfig());
    expect(ctx.config).toEqual(defaultConfig());
  });

  it("uses <homedir>/learn-rig by default", async () => {
    const ctx = await ensureHome({ env: {}, homedir: temp });
    expect(ctx.home).toEqual({ path: join(temp, "learn-rig"), from: "default" });
  });

  it("is idempotent and keeps an existing config", async () => {
    const home = join(temp, "home");
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    await updateConfig(home, (config) => ({ ...config, roots: [join(temp, "extra")] }));
    const before = await readFile(join(home, "config.json"), "utf8");
    const tree = await sortedTree(home);
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    expect(await readFile(join(home, "config.json"), "utf8")).toBe(before);
    expect(await sortedTree(home)).toEqual(tree);
  });

  it("adds a folder that an older home doesn't have", async () => {
    const home = join(temp, "home");
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    await rm(join(home, "creating"), { recursive: true });
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    expect(await sortedTree(home)).toContain("creating");
  });

  it("does not create rigs/ when the library lives elsewhere", async () => {
    const home = join(temp, "home");
    const library = join(temp, "lib");
    const ctx = await ensureHome({
      env: { LEARN_RIG_HOME: home, LEARN_RIG_LIBRARY: library },
      homedir: temp,
    });
    expect(ctx.library).toEqual({ path: library, from: "env" });
    expect(await sortedTree(home)).toEqual([
      "cache",
      "config.json",
      "creating",
      "grading",
      "jobs",
      "locks",
    ]);
  });

  it("refuses a home inside the install folder (precondition) and creates nothing", async () => {
    const install = join(temp, "install");
    const home = join(install, "home");
    await expect(
      ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp, installDir: install }),
    ).rejects.toMatchObject({ kind: "precondition" });
    expect(await readdir(temp)).toEqual([]);
  });

  it("refuses to start with an invalid config, leaving the file untouched", async () => {
    const home = join(temp, "home");
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    const bad = '{ "version": 1, "roots": "nope" }\n';
    await writeFile(join(home, "config.json"), bad);
    await expect(ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp })).rejects.toThrow(
      ConfigError,
    );
    expect(await readFile(join(home, "config.json"), "utf8")).toBe(bad);
  });

  it.skipIf(process.platform === "win32")("writes config.json with mode 0600", async () => {
    const home = join(temp, "home");
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    expect((await stat(join(home, "config.json"))).mode & 0o777).toBe(0o600);
    await updateConfig(home, (config) => config);
    expect((await stat(join(home, "config.json"))).mode & 0o777).toBe(0o600);
  });
});

describe("readConfig / parseConfig", () => {
  it("returns the default config when the file is missing", async () => {
    expect(await readConfig(join(temp, "none"))).toEqual(defaultConfig());
  });

  it("fills defaults for omitted lists", () => {
    expect(parseConfig('{"version":1}', "config.json", "posix")).toEqual(defaultConfig());
  });

  it("reports invalid JSON with its line", () => {
    try {
      parseConfig('{\n  "version": 1,\n  oops\n}', "/h/config.json", "posix");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).line).toBe(3);
      expect((error as ConfigError).message).toContain("invalid JSON");
      expect((error as ConfigError).kind).toBe("usage");
    }
  });

  it("reports a schema problem with its field and line", () => {
    const text = '{\n  "version": 1,\n  "roots": [\n    "relative/path"\n  ]\n}\n';
    try {
      parseConfig(text, "/h/config.json", "posix");
      expect.unreachable();
    } catch (error) {
      expect((error as ConfigError).field).toBe("roots[0]");
      expect((error as ConfigError).line).toBe(4);
      expect((error as ConfigError).message).toContain("/h/config.json:4 (roots[0])");
    }
  });

  it("reports an unknown field", () => {
    expect(() => parseConfig('{"version":1,"color":"red"}', "c", "posix")).toThrow(
      /unknown field `color`/,
    );
  });

  it("refuses an unknown version", () => {
    expect(() => parseConfig('{"version":2}', "c", "posix")).toThrow(ConfigError);
  });

  it("validates paths per platform", () => {
    const win = configSchemaFor("win32");
    expect(win.safeParse({ version: 1, library: "C:\\lib" }).success).toBe(true);
    expect(win.safeParse({ version: 1, library: "/lib" }).success).toBe(false);
    expect(configSchemaFor("posix").safeParse({ version: 1, library: "C:\\lib" }).success).toBe(
      false,
    );
  });

  it("round-trips through serializeConfig", () => {
    const config = { ...defaultConfig(), roots: ["/a"], settings: { agent: "claude-code" } };
    expect(parseConfig(serializeConfig(config), "c", "posix")).toEqual(config);
  });
});

describe("updateConfig", () => {
  it("applies a change and returns the saved config", async () => {
    const home = join(temp, "home");
    const saved = await updateConfig(home, (config) => ({ ...config, rigs: [join(temp, "r")] }));
    expect(saved.rigs).toEqual([join(temp, "r")]);
    expect((await readConfig(home)).rigs).toEqual([join(temp, "r")]);
  });

  it("accepts an in-place mutation", async () => {
    const home = join(temp, "home");
    await updateConfig(home, (config) => {
      config.roots.push(join(temp, "x"));
      return undefined;
    });
    expect((await readConfig(home)).roots).toEqual([join(temp, "x")]);
  });

  it("refuses a change that makes the config invalid, leaving the file as it was", async () => {
    const home = join(temp, "home");
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    const before = await readFile(join(home, "config.json"), "utf8");
    await expect(
      updateConfig(home, (config) => ({ ...config, roots: ["relative"] })),
    ).rejects.toThrow(ConfigError);
    expect(await readFile(join(home, "config.json"), "utf8")).toBe(before);
  });

  it("never overwrites a file it cannot parse", async () => {
    const home = join(temp, "home");
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    await writeFile(join(home, "config.json"), "not json");
    await expect(updateConfig(home, (config) => config)).rejects.toThrow(ConfigError);
    expect(await readFile(join(home, "config.json"), "utf8")).toBe("not json");
  });

  it("releases the lock after a failure and leaves no temp files", async () => {
    const home = join(temp, "home");
    await expect(
      updateConfig(home, () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    await updateConfig(home, (config) => config);
    expect((await readdir(home)).sort()).toEqual(["config.json"]);
  });

  it("serializes concurrent in-process updates without losing any", async () => {
    const home = join(temp, "home");
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        updateConfig(home, (config) => ({
          ...config,
          roots: [...config.roots, join(temp, `r${index}`)],
        })),
      ),
    );
    expect((await readConfig(home)).roots).toHaveLength(8);
  });

  it("two processes updating at once both land", { timeout: 60_000 }, async () => {
    const home = join(temp, "home");
    await ensureHome({ env: { LEARN_RIG_HOME: home }, homedir: temp });
    const child = fileURLToPath(new URL("./update-child.ts", import.meta.url));
    const hook = new URL("../../../../scripts/test-support/register-ts.mjs", import.meta.url).href;
    const runChild = (prefix: string) =>
      execa(
        process.execPath,
        ["--conditions=@learn-rig/source", "--import", hook, child, home, prefix, "5"],
        { cwd: fileURLToPath(new URL("../..", import.meta.url)) },
      );
    await Promise.all([runChild(join(temp, "a")), runChild(join(temp, "b"))]);
    const roots = (await readConfig(home)).roots;
    expect(roots).toHaveLength(10);
    expect(roots.filter((root) => root.startsWith(join(temp, "a")))).toHaveLength(5);
  });
});

describe("HomeError", () => {
  it("carries its kind", () => {
    const error = new HomeError("precondition", "x");
    expect(error.kind).toBe("precondition");
    expect(error).toBeInstanceOf(Error);
  });
});
