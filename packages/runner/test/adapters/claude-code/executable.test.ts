import { describe, expect, it } from "vitest";
import { getEnv, resolveExecutable } from "../../../src/adapters/claude-code/executable.js";

const existsIn = (files: string[]) => {
  const set = new Set(files.map((file) => file.toLowerCase()));
  return (path: string) => set.has(path.toLowerCase());
};

describe("resolveExecutable on POSIX", () => {
  const env = { PATH: "/opt/a/bin::/usr/bin:relative/bin" };

  it("searches PATH in order", () => {
    const exists = existsIn(["/opt/a/bin/claude", "/usr/bin/claude"]);
    expect(resolveExecutable("claude", env, "posix", exists)).toEqual({
      path: "/opt/a/bin/claude",
      kind: "native",
    });
  });

  it("skips empty and relative PATH entries", () => {
    const seen: string[] = [];
    resolveExecutable("claude", env, "posix", (path) => {
      seen.push(path);
      return false;
    });
    expect(seen).toEqual(["/opt/a/bin/claude", "/usr/bin/claude"]);
  });

  it("checks an absolute path as is", () => {
    expect(resolveExecutable("/x/claude", {}, "posix", existsIn(["/x/claude"]))).toEqual({
      path: "/x/claude",
      kind: "native",
    });
    expect(resolveExecutable("/x/claude", {}, "posix", () => false)).toBeNull();
  });

  it("returns null when nothing is found, for empty names and relative paths", () => {
    expect(resolveExecutable("claude", env, "posix", () => false)).toBeNull();
    expect(resolveExecutable("claude", {}, "posix", () => true)).toBeNull();
    expect(resolveExecutable("", env, "posix", () => true)).toBeNull();
    expect(resolveExecutable("bin/claude", env, "posix", () => true)).toBeNull();
    expect(resolveExecutable("a\0b", env, "posix", () => true)).toBeNull();
  });

  it("is case-sensitive about PATH on POSIX", () => {
    expect(resolveExecutable("claude", { Path: "/x" }, "posix", () => true)).toBeNull();
  });
});

describe("resolveExecutable on win32", () => {
  const env = { Path: "C:\\tools;;C:\\npm", PATHEXT: ".COM;.EXE;.BAT;.CMD" };

  it("prefers .exe over .cmd in the same folder", () => {
    const exists = existsIn(["C:\\tools\\claude.cmd", "C:\\tools\\claude.exe"]);
    expect(resolveExecutable("claude", env, "win32", exists)).toEqual({
      path: "C:\\tools\\claude.exe",
      kind: "native",
    });
  });

  it("prefers .exe even when PATHEXT lists .CMD first", () => {
    const exists = existsIn(["C:\\tools\\claude.cmd", "C:\\tools\\claude.exe"]);
    expect(
      resolveExecutable("claude", { ...env, PATHEXT: ".CMD;.EXE" }, "win32", exists)?.path,
    ).toBe("C:\\tools\\claude.exe");
  });

  it("returns a cmd-shim when only claude.cmd exists", () => {
    expect(resolveExecutable("claude", env, "win32", existsIn(["C:\\npm\\claude.cmd"]))).toEqual({
      path: "C:\\npm\\claude.cmd",
      kind: "cmd-shim",
    });
  });

  it("classifies .bat as cmd-shim and other PATHEXT types as script", () => {
    expect(resolveExecutable("claude", env, "win32", existsIn(["C:\\npm\\claude.bat"]))?.kind).toBe(
      "cmd-shim",
    );
    expect(
      resolveExecutable(
        "claude",
        { ...env, PATHEXT: ".JS" },
        "win32",
        existsIn(["C:\\npm\\claude.js"]),
      )?.kind,
    ).toBe("script");
  });

  it("never matches an extension-less file", () => {
    expect(resolveExecutable("claude", env, "win32", existsIn(["C:\\tools\\claude"]))).toBeNull();
  });

  it("checks an absolute path, with or without extension", () => {
    expect(
      resolveExecutable("C:\\x\\claude.exe", env, "win32", existsIn(["C:\\x\\claude.exe"])),
    ).toEqual({ path: "C:\\x\\claude.exe", kind: "native" });
    expect(
      resolveExecutable("C:\\x\\claude", env, "win32", existsIn(["C:\\x\\claude.cmd"])),
    ).toEqual({ path: "C:\\x\\claude.cmd", kind: "cmd-shim" });
    expect(
      resolveExecutable("C:/x/claude.exe", env, "win32", existsIn(["C:\\x\\claude.exe"]))?.path,
    ).toBe("C:\\x\\claude.exe");
  });

  it("refuses UNC paths", () => {
    expect(resolveExecutable("\\\\srv\\share\\claude.exe", env, "win32", () => true)).toBeNull();
  });

  it("falls back to the default PATHEXT and strips quoted PATH entries", () => {
    const found = resolveExecutable(
      "claude",
      { PATH: '"C:\\Program Files\\x"' },
      "win32",
      existsIn(["C:\\Program Files\\x\\claude.exe"]),
    );
    expect(found?.path).toBe("C:\\Program Files\\x\\claude.exe");
  });

  it("returns null when nothing is found", () => {
    expect(resolveExecutable("claude", env, "win32", () => false)).toBeNull();
  });
});

describe("getEnv", () => {
  it("is case-insensitive on win32 only", () => {
    expect(getEnv({ Path: "a" }, "PATH", "win32")).toBe("a");
    expect(getEnv({ Path: "a" }, "PATH", "posix")).toBeUndefined();
  });
});
