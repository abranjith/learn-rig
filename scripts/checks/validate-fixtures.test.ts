import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type CliResult,
  findPaperRigs,
  type ValidateFixturesDeps,
  validateFixtures,
} from "./validate-fixtures.ts";

const ok: CliResult = { exitCode: 0, stdout: '{"ok":true}', stderr: "" };
const HELP_WITH_VALIDATE: CliResult = {
  exitCode: 0,
  stdout: "Usage: rig [options] [command]\n\nCommands:\n  validate [options] <rig>  check a rig\n",
  stderr: "",
};

function fake(
  rigs: string[],
  results: Record<string, CliResult> = {},
  help: CliResult = HELP_WITH_VALIDATE,
) {
  let out = "";
  let err = "";
  const calls: (readonly string[])[] = [];
  const deps: ValidateFixturesDeps = {
    listRigs: async () => rigs,
    runCli: async (args) => {
      if (args[0] === "--help") {
        return help;
      }
      calls.push(args);
      return results[args[1] ?? ""] ?? ok;
    },
    stdout: { write: (chunk: string) => (out += chunk) },
    stderr: { write: (chunk: string) => (err += chunk) },
  };
  return { deps, calls, out: () => out, err: () => err };
}

describe("validateFixtures", () => {
  it("passes with a clear message when there are no paper rigs", async () => {
    const run = fake([]);
    expect(await validateFixtures(run.deps)).toBe(0);
    expect(run.out()).toBe("0 paper rigs found.\n");
    expect(run.calls).toEqual([]);
  });

  it("passes when every rig validates", async () => {
    const run = fake(["fixtures/rigs/b-mini", "fixtures/rigs/a-mini"]);
    expect(await validateFixtures(run.deps)).toBe(0);
    expect(run.out()).toContain("2 paper rigs: 2 passed, 0 failed.");
  });

  it("runs the CLI with an argument array, one rig at a time, in name order", async () => {
    const run = fake(["fixtures/rigs/b-mini", "fixtures/rigs/a-mini"]);
    await validateFixtures(run.deps);
    expect(run.calls).toEqual([
      ["validate", "fixtures/rigs/a-mini", "--json"],
      ["validate", "fixtures/rigs/b-mini", "--json"],
    ]);
  });

  it("fails naming the rig that fails, with the CLI output indented", async () => {
    const run = fake(["fixtures/rigs/a-mini", "fixtures/rigs/b-mini"], {
      "fixtures/rigs/b-mini": { exitCode: 2, stdout: "layer.md: missing hunch", stderr: "" },
    });
    expect(await validateFixtures(run.deps)).toBe(1);
    expect(run.out()).toContain("FAIL  fixtures/rigs/b-mini (exit 2)");
    expect(run.out()).toContain("      layer.md: missing hunch");
    expect(run.out()).toContain("2 paper rigs: 1 passed, 1 failed.");
  });

  it("keeps validating after a failure so every failure is reported", async () => {
    const run = fake(["fixtures/rigs/a", "fixtures/rigs/b", "fixtures/rigs/c"], {
      "fixtures/rigs/a": { exitCode: 1, stdout: "", stderr: "boom" },
      "fixtures/rigs/c": { exitCode: 2, stdout: "", stderr: "bad" },
    });
    expect(await validateFixtures(run.deps)).toBe(1);
    expect(run.calls).toHaveLength(3);
    expect(run.out()).toContain("1 passed, 2 failed");
  });

  it.each([
    [
      "help without a validate command",
      { exitCode: 0, stdout: "Usage: rig [options]\n", stderr: "" },
    ],
    [
      "help mentioning validate only in prose",
      {
        exitCode: 0,
        stdout: "Usage: rig\nRun validate later.\n",
        stderr: "",
      },
    ],
    ["a CLI that fails to start", { exitCode: 1, stdout: "", stderr: "Cannot find module" }],
  ])("fails clearly when rigs exist but rig validate is unavailable: %s", async (_name, help) => {
    const run = fake(["fixtures/rigs/a-mini"], {}, help);
    expect(await validateFixtures(run.deps)).toBe(1);
    expect(run.err()).toContain("rig validate not available");
    expect(run.calls).toEqual([]);
  });

  it("does not ask for help when there are no rigs", async () => {
    let helpAsked = false;
    const run = fake([]);
    await validateFixtures({
      ...run.deps,
      runCli: async (args) => {
        helpAsked ||= args[0] === "--help";
        return run.deps.runCli(args);
      },
    });
    expect(helpAsked).toBe(false);
  });
});

describe("findPaperRigs", () => {
  it("lists only subfolders that contain the manifest", async () => {
    const dir = await mkdtemp(join(tmpdir(), "learn-rig-fixtures-"));
    try {
      await mkdir(join(dir, "a-mini"));
      await writeFile(join(dir, "a-mini", "rig.yaml"), "id: a\n");
      await mkdir(join(dir, "no-manifest"));
      await writeFile(join(dir, "no-manifest", "notes.md"), "x");
      await writeFile(join(dir, "README.md"), "x");
      expect(await findPaperRigs(dir, "rig.yaml")).toEqual(["fixtures/rigs/a-mini"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns no rigs when the fixtures folder does not exist", async () => {
    expect(await findPaperRigs(join(tmpdir(), "learn-rig-missing-xyz"), "rig.yaml")).toEqual([]);
  });
});
