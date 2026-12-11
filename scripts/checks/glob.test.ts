import { describe, expect, it } from "vitest";
import { globToRegExp, inScope, matchesAny } from "./glob.ts";

describe("globToRegExp", () => {
  it.each([
    ["packages/*/src/**", "packages/runner/src/index.ts", true],
    ["packages/*/src/**", "packages/runner/src/deep/a/b.ts", true],
    ["packages/*/src/**", "packages/runner/test/index.ts", false],
    ["packages/*/src/**", "packages/a/b/src/index.ts", false],
    ["**/*.test.ts", "scripts/checks/glob.test.ts", true],
    ["**/*.test.ts", "glob.test.ts", true],
    ["**/*.test.ts", "glob.test.tsx", false],
    ["**/test/**", "apps/cli/test/main.test.ts", true],
    ["**/test/**", "apps/cli/src/test-utils.ts", false],
    ["*.{ts,tsx}", "a.tsx", true],
    ["*.{ts,tsx}", "a.css", false],
    ["file?.ts", "file1.ts", true],
    ["file?.ts", "file/.ts", false],
    ["a.b", "axb", false],
    ["weird{", "weird{", true],
  ])("%s matches %s → %s", (glob, path, expected) => {
    expect(globToRegExp(glob).test(path)).toBe(expected);
  });
});

describe("matchesAny / inScope", () => {
  it("matches when any glob matches", () => {
    expect(matchesAny("apps/web/src/x.ts", ["packages/**", "apps/**"])).toBe(true);
    expect(matchesAny("docs/x.md", ["packages/**", "apps/**"])).toBe(false);
    expect(matchesAny("x", [])).toBe(false);
  });

  it("applies exclusions after scan globs", () => {
    const scope = { scan: ["apps/*/src/**"], exclude: ["**/*.test.ts"] };
    expect(inScope("apps/cli/src/main.ts", scope)).toBe(true);
    expect(inScope("apps/cli/src/main.test.ts", scope)).toBe(false);
    expect(inScope("apps/cli/README.md", scope)).toBe(false);
    expect(inScope("apps/cli/src/main.ts", { scan: ["apps/**"] })).toBe(true);
  });
});
