import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applySetting,
  defaultConfig,
  getSetting,
  HomeError,
  isSettingKey,
  readConfig,
  SETTING_KEYS,
  setSetting,
} from "../../src/index.js";

const ctx = { platform: "posix" as const, knownAgents: ["claude-code"] };

describe("applySetting", () => {
  it("sets an absolute library, normalized", () => {
    expect(applySetting(defaultConfig(), "library", "/data/rigs/", ctx).library).toBe("/data/rigs");
  });

  it("clears the library with an empty value", () => {
    const config = { ...defaultConfig(), library: "/x" };
    expect("library" in applySetting(config, "library", "", ctx)).toBe(false);
  });

  it.each(["rigs", "./rigs", "~/rigs"])("refuses the relative library %s", (value) => {
    expect(() => applySetting(defaultConfig(), "library", value, ctx)).toThrow(/absolute/);
  });

  it("sets and clears a known agent", () => {
    const set = applySetting(defaultConfig(), "agent", "claude-code", ctx);
    expect(set.settings.agent).toBe("claude-code");
    expect(applySetting(set, "agent", "", ctx).settings).toEqual({});
  });

  it("sets, reads and clears git-init; a fresh config reads as ask", () => {
    expect(getSetting(defaultConfig(), "git-init")).toBe("ask");
    const always = applySetting(defaultConfig(), "git-init", "always", ctx);
    expect(always.settings["git-init"]).toBe("always");
    expect(getSetting(always, "git-init")).toBe("always");
    expect(applySetting(always, "git-init", "ask", ctx).settings["git-init"]).toBe("ask");
    expect(applySetting(always, "git-init", "", ctx).settings).toEqual({});
  });

  it("refuses another git-init value and lists the valid ones", () => {
    expect(() => applySetting(defaultConfig(), "git-init", "sometimes", ctx)).toThrow(
      /git-init must be one of: ask, always; got "sometimes"/,
    );
  });

  it("refuses an unknown agent and names the known ones", () => {
    expect(() => applySetting(defaultConfig(), "agent", "other", ctx)).toThrow(
      /known agents: claude-code/,
    );
  });

  it("refuses an unknown key, listing the valid keys", () => {
    try {
      applySetting(defaultConfig(), "colour", "x", ctx);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HomeError);
      expect((error as HomeError).kind).toBe("usage");
      expect((error as Error).message).toContain(SETTING_KEYS.join(", "));
    }
  });
});

describe("getSetting", () => {
  it("reads library and agent", () => {
    const config = { ...defaultConfig(), library: "/l", settings: { agent: "claude-code" } };
    expect(getSetting(config, "library")).toBe("/l");
    expect(getSetting(config, "agent")).toBe("claude-code");
    expect(getSetting(defaultConfig(), "library")).toBeUndefined();
  });

  it("refuses an unknown key", () => {
    expect(() => getSetting(defaultConfig(), "nope")).toThrow(HomeError);
  });

  it("knows its keys", () => {
    expect(isSettingKey("library")).toBe(true);
    expect(isSettingKey("roots")).toBe(false);
  });
});

describe("setSetting", () => {
  let temp: string;
  beforeEach(async () => {
    temp = await mkdtemp(join(tmpdir(), "learn-rig-settings-"));
  });
  afterEach(async () => {
    await rm(temp, { recursive: true, force: true });
  });

  it("saves the library and creates its folder", async () => {
    const library = join(temp, "lib", "nested");
    await setSetting(temp, "library", library, { knownAgents: [] });
    expect((await readConfig(temp)).library).toBe(library);
    expect((await stat(library)).isDirectory()).toBe(true);
  });

  it("never touches the file for a bad value", async () => {
    await expect(setSetting(temp, "library", "rel", { knownAgents: [] })).rejects.toThrow(
      HomeError,
    );
    await expect(readFile(join(temp, "config.json"), "utf8")).rejects.toThrow();
  });
});
