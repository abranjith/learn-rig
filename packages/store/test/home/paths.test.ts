import { describe, expect, it } from "vitest";
import { HomeError, homeLayout, resolveHome, resolveLibrary } from "../../src/index.js";

describe("resolveHome", () => {
  it("uses LEARN_RIG_HOME when set", () => {
    expect(resolveHome({ LEARN_RIG_HOME: "/data/lr" }, "/home/<user>", "posix")).toEqual({
      path: "/data/lr",
      from: "env",
    });
  });

  it("defaults to <os home>/learn-rig", () => {
    expect(resolveHome({}, "/home/<user>", "posix")).toEqual({
      path: "/home/<user>/learn-rig",
      from: "default",
    });
    expect(resolveHome({}, "C:\\Users\\<user>", "win32")).toEqual({
      path: "C:\\Users\\<user>\\learn-rig",
      from: "default",
    });
  });

  it("treats an empty LEARN_RIG_HOME as unset", () => {
    expect(resolveHome({ LEARN_RIG_HOME: "" }, "/home/<user>", "posix").from).toBe("default");
  });

  it("normalizes a trailing separator and dot segments", () => {
    expect(resolveHome({ LEARN_RIG_HOME: "/data/./lr/" }, "/h", "posix").path).toBe("/data/lr");
    expect(resolveHome({ LEARN_RIG_HOME: "D:\\x\\..\\lr\\" }, "C:\\h", "win32").path).toBe(
      "D:\\lr",
    );
  });

  it.each([
    ["relative", "lr", "posix"],
    ["tilde", "~/lr", "posix"],
    ["relative on Windows", "lr\\x", "win32"],
    ["drive-relative", "C:lr", "win32"],
    ["UNC", "\\\\server\\share\\lr", "win32"],
  ] as const)("refuses a %s LEARN_RIG_HOME", (_name, value, platform) => {
    expect(() => resolveHome({ LEARN_RIG_HOME: value }, "/h", platform)).toThrow(HomeError);
    try {
      resolveHome({ LEARN_RIG_HOME: value }, "/h", platform);
    } catch (error) {
      expect((error as HomeError).kind).toBe("usage");
      expect((error as Error).message).toContain("absolute");
    }
  });
});

describe("resolveLibrary", () => {
  const base = { home: "/h", platform: "posix" as const };

  it.each([
    [
      "--in beats everything",
      { inFlag: "/in", env: { LEARN_RIG_LIBRARY: "/env" }, setting: "/set" },
      "/in",
      "flag",
    ],
    [
      "env beats the setting",
      { env: { LEARN_RIG_LIBRARY: "/env" }, setting: "/set" },
      "/env",
      "env",
    ],
    ["the setting beats the default", { env: {}, setting: "/set" }, "/set", "setting"],
    ["the default is <home>/rigs", { env: {} }, "/h/rigs", "default"],
    ["an empty env var is unset", { env: { LEARN_RIG_LIBRARY: "" } }, "/h/rigs", "default"],
  ])("%s", (_name, inputs, path, from) => {
    expect(resolveLibrary({ ...base, ...inputs })).toEqual({ path, from });
  });

  it("refuses a relative LEARN_RIG_LIBRARY", () => {
    expect(() => resolveLibrary({ ...base, env: { LEARN_RIG_LIBRARY: "rigs" } })).toThrow(
      /LEARN_RIG_LIBRARY must be an absolute path/,
    );
  });

  it("refuses a relative --in", () => {
    expect(() => resolveLibrary({ ...base, env: {}, inFlag: "./x" })).toThrow(/--in/);
  });
});

describe("homeLayout", () => {
  it("lists the fixed files and folders", () => {
    expect(homeLayout("/h", "posix")).toEqual({
      home: "/h",
      config: "/h/config.json",
      rigs: "/h/rigs",
      jobs: "/h/jobs",
      locks: "/h/locks",
      cache: "/h/cache",
      builds: "/h/builds",
      grading: "/h/grading",
      creating: "/h/creating",
    });
    expect(homeLayout("C:\\h", "win32").config).toBe("C:\\h\\config.json");
  });
});
