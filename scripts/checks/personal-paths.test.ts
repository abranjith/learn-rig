import { describe, expect, it } from "vitest";
import { checkPersonalPaths, looksBinary } from "./personal-paths.ts";

// Real-looking paths are assembled at runtime so this file never contains one literally.
const win = (sep: string, user: string) => ["C:", "Users", user, "proj"].join(sep);
const unix = (root: string, user: string) => `/${root}/${user}/proj`;

const scan = (text: string, path = "docs/setup.md") => checkPersonalPaths([{ path, text }]);

describe("checkPersonalPaths", () => {
  it.each([
    ["Windows backslash", win("\\", "jdoe")],
    ["Windows escaped backslash", win("\\\\", "jdoe")],
    ["Windows forward slash", win("/", "jdoe")],
    ["lowercase drive", win("\\", "jdoe").replace("C:", "d:")],
    ["macOS", unix("Users", "jdoe")],
    ["Linux", unix("home", "jdoe")],
    ["file URL", `file:///${win("/", "jdoe")}`],
    ["quoted", `"${unix("home", "jdoe")}"`],
  ])("flags a %s path", (_kind, path) => {
    const violations = scan(`see ${path} for details`);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain('"jdoe"');
    expect(violations[0]?.line).toBe(1);
  });

  it.each([
    "<user>",
    "<name>",
    "$USER",
    "%USERNAME%",
    "{user}",
    "you",
    "someone",
    "example",
    "runner",
    "USER",
  ])("allows the placeholder %s", (user) => {
    expect(scan(win("\\", user))).toEqual([]);
    expect(scan(unix("home", user))).toEqual([]);
  });

  it("ignores paths that only look similar", () => {
    expect(scan("see ~/learn-rig/rigs and ./home/x and api/Users/list")).toEqual([]);
    expect(scan("route /homepage/index")).toEqual([]);
  });

  it("reports every occurrence with its line", () => {
    const text = ["ok", unix("home", "a"), `${unix("Users", "b")} ${win("\\", "c")}`].join("\r\n");
    expect(scan(text).map((violation) => violation.line)).toEqual([2, 3, 3]);
  });

  it("checks every file type, not only source", () => {
    expect(scan(unix("home", "jdoe"), "package.json")).toHaveLength(1);
  });

  it("skips binary files", () => {
    expect(scan(`\u0000PNG${unix("home", "jdoe")}`, "logo.png")).toEqual([]);
  });

  it("detects binary content by NUL bytes", () => {
    expect(looksBinary("abc\u0000")).toBe(true);
    expect(looksBinary("plain text")).toBe(false);
  });
});
