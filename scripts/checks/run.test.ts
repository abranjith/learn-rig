import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECKS, type CheckDeps, formatViolation, main } from "./run.ts";
import { violationSchema } from "./types.ts";

const realConfig = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./config/${name}`, import.meta.url), "utf8"));

const manifest = (name: string, deps: Record<string, string> = {}) =>
  JSON.stringify({ name, dependencies: deps }, null, 2);

/** A clean workspace that satisfies every check. */
function cleanFiles(): Record<string, string> {
  const ws = "workspace:*";
  return {
    "packages/contract/package.json": manifest("@learn-rig/contract"),
    "packages/runner/package.json": manifest("@learn-rig/runner", { "@learn-rig/contract": ws }),
    "packages/store/package.json": manifest("@learn-rig/store", { "@learn-rig/contract": ws }),
    "packages/ui/package.json": manifest("@learn-rig/ui"),
    "apps/web/package.json": manifest("@learn-rig/web", { "@learn-rig/ui": ws }),
    "apps/server/package.json": manifest("@learn-rig/server", { "@learn-rig/store": ws }),
    "apps/cli/package.json": manifest("@learn-rig/cli", { "@learn-rig/runner": ws }),
    "packages/runner/src/index.ts": "export const packageName = 'runner';\n",
  };
}

interface FakeDeps extends CheckDeps {
  readonly out: () => string;
  readonly err: () => string;
}

function fakeDeps(
  files: Record<string, string | undefined>,
  config: (name: string) => unknown = realConfig,
): FakeDeps {
  let out = "";
  let err = "";
  return {
    listTree: async () => [],
    readBytes: async () => Buffer.alloc(0),
    listFiles: async () => Object.keys(files),
    readText: async (path) =>
      files[path] ??
      (path === "skills/skills.lock.json"
        ? JSON.stringify({ lockVersion: 1, skills: {} })
        : undefined),
    loadConfig: async (name) => config(name),
    stdout: { write: (chunk: string) => (out += chunk) },
    stderr: { write: (chunk: string) => (err += chunk) },
    out: () => out,
    err: () => err,
  };
}

describe("main", () => {
  it("exits 0 and says so when every check passes", async () => {
    const deps = fakeDeps(cleanFiles());
    expect(await main([], deps)).toBe(0);
    expect(deps.out()).toContain("All checks passed");
    expect(deps.err()).toBe("");
  });

  it("exits 1 and prints file:line for violations", async () => {
    const deps = fakeDeps({
      ...cleanFiles(),
      "packages/runner/src/x.ts": "a\nconst awsRegion = 1;",
    });
    expect(await main([], deps)).toBe(1);
    expect(deps.out()).toContain("packages/runner/src/x.ts:2  [domain-terms]");
    expect(deps.out()).toContain("1 violation(s) found.");
  });

  it("runs only the named checks", async () => {
    const deps = fakeDeps({ ...cleanFiles(), "packages/runner/src/x.ts": "const aws = 1;" });
    expect(await main(["dependencies"], deps)).toBe(0);
    expect(deps.out()).toContain("(dependencies)");
  });

  it("emits violations as JSON matching the Violation schema", async () => {
    const deps = fakeDeps({ ...cleanFiles(), "packages/runner/src/x.ts": "const aws = 1;" });
    expect(await main(["--json"], deps)).toBe(1);
    const parsed = violationSchema.array().parse(JSON.parse(deps.out()));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.check).toBe("domain-terms");
  });

  it("emits an empty JSON array when clean", async () => {
    const deps = fakeDeps(cleanFiles());
    expect(await main(["--json"], deps)).toBe(0);
    expect(JSON.parse(deps.out())).toEqual([]);
  });

  it("exits 2 for an unknown check name", async () => {
    const deps = fakeDeps(cleanFiles());
    expect(await main(["nope"], deps)).toBe(2);
    expect(deps.err()).toContain("Unknown check: nope");
  });

  it("exits 2 for an unknown option", async () => {
    const deps = fakeDeps(cleanFiles());
    expect(await main(["--frobnicate"], deps)).toBe(2);
    expect(deps.err()).toContain("Usage: pnpm check");
  });

  it("exits 2 when a config file is invalid", async () => {
    const deps = fakeDeps(cleanFiles(), (name) =>
      name === "domain-terms.json" ? { terms: "aws" } : realConfig(name),
    );
    expect(await main(["domain-terms"], deps)).toBe(2);
    expect(deps.err()).toContain("scripts/checks/config/domain-terms.json");
  });

  it("exits 2 when a package manifest is malformed", async () => {
    const deps = fakeDeps({ ...cleanFiles(), "apps/cli/package.json": "{ not json" });
    expect(await main(["dependencies"], deps)).toBe(2);
    expect(deps.err()).toContain("Check configuration error");
  });

  it("skips files that disappeared after being listed", async () => {
    const deps = fakeDeps({ ...cleanFiles(), "packages/runner/src/gone.ts": undefined });
    expect(await main([], deps)).toBe(0);
  });

  it("normalizes Windows paths before checking", async () => {
    const files = cleanFiles();
    const deps = fakeDeps({ ...files, "packages\\runner\\src\\x.ts": "const aws = 1;" });
    expect(await main(["domain-terms"], deps)).toBe(1);
    expect(deps.out()).toContain("packages/runner/src/x.ts:1");
  });

  it("lists files only once even when several checks run", async () => {
    let calls = 0;
    const deps = fakeDeps(cleanFiles());
    const counting: CheckDeps = {
      ...deps,
      listFiles: async () => {
        calls += 1;
        return deps.listFiles();
      },
    };
    await main([], counting);
    expect(calls).toBe(1);
  });

  it("registers the implemented checks", () => {
    expect(Object.keys(CHECKS).sort()).toEqual([
      "dependencies",
      "domain-terms",
      "personal-paths",
      "raw-style",
      "skills",
      "subprocess",
      "vocabulary",
    ]);
  });
});

describe("formatViolation", () => {
  it("omits line 0 for package-level violations", () => {
    expect(
      formatViolation({ check: "dependencies", file: "a.json", line: 0, match: "m", message: "x" }),
    ).toBe("a.json  [dependencies] x (m)");
  });
});
it("returns setup errors for invalid vocabulary config and syntax", async () => {
  expect(
    await main(
      ["vocabulary"],
      fakeDeps({}, () => ({})),
    ),
  ).toBe(2);
  const deps = fakeDeps({ "apps/web/src/copy/bad.ts": "const =" });
  expect(await main(["vocabulary"], deps)).toBe(2);
  expect(deps.err()).toContain("bad.ts");
});
