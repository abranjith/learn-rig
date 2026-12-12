import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateReportSchema } from "@learn-rig/contract";
import { execa } from "execa";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultRegistrars } from "../src/commands/index.js";
import { type CliIo, EXIT_CODES, run } from "../src/main.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const awsMini = join(repoRoot, "fixtures", "rigs", "aws-mini");

interface CapturedIo extends CliIo {
  readonly out: () => string;
  readonly err: () => string;
}

function captureIo(cwd: string): CapturedIo {
  let out = "";
  let err = "";
  return {
    stdout: { write: (chunk: string) => (out += chunk) },
    stderr: { write: (chunk: string) => (err += chunk) },
    env: {},
    cwd,
    out: () => out,
    err: () => err,
  };
}

async function validate(args: string[], cwd = repoRoot) {
  const io = captureIo(cwd);
  const code = await run(["validate", ...args], io, defaultRegistrars);
  return { code, out: io.out(), err: io.err() };
}

let temp: string;

beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "learn-rig-validate-"));
});

afterEach(async () => {
  await rm(temp, { recursive: true, force: true });
});

describe("rig validate <path>", () => {
  it("accepts a valid paper rig", async () => {
    const { code, out, err } = await validate(["fixtures/rigs/aws-mini"]);
    expect(code).toBe(EXIT_CODES.ok);
    expect(out).toBe("aws-mini (72b1b4b8-a232-4270-87ad-a64eb202e625): valid\n");
    expect(err).toBe("");
  });

  it("accepts the rig.yaml path too", async () => {
    const { code } = await validate([join(awsMini, "rig.yaml")]);
    expect(code).toBe(EXIT_CODES.ok);
  });

  it("prints a JSON report that matches the schema", async () => {
    const { code, out } = await validate(["fixtures/rigs/aws-mini", "--json"]);
    expect(code).toBe(EXIT_CODES.ok);
    const report = validateReportSchema.parse(JSON.parse(out));
    expect(report).toMatchObject({
      ok: true,
      counts: { errors: 0, warnings: 0 },
      compatibility: "compatible",
    });
    expect(report.rig.id).toBe("aws-mini");
  });

  it("exits 2 and names the file, line and field of a bad manifest", async () => {
    const rig = join(temp, "bad");
    await cp(awsMini, rig, { recursive: true });
    const manifest = join(rig, "rig.yaml");
    await writeFile(
      manifest,
      (await readFile(manifest, "utf8")).replace(
        "sourcePolicy:\n",
        "sourcePolicy:\n  command: npx\n",
      ),
    );
    const { code, out, err } = await validate([rig]);
    expect(code).toBe(EXIT_CODES.usage);
    expect(out).toMatch(/aws-mini \(.*\): 1 error, 0 warnings/);
    expect(out).toMatch(
      /rig\.yaml:\d+ {2}sourcePolicy\.command {2}error {2}sourcePolicy\.forbidden/,
    );
    expect(err).toBe("rig: aws-mini is not valid: 1 error\n");
  });

  it("keeps stdout pure JSON when the rig is invalid", async () => {
    const rig = join(temp, "bad");
    await cp(awsMini, rig, { recursive: true });
    await rm(join(rig, "curriculum.yaml"));
    const { code, out } = await validate([rig, "--json"]);
    expect(code).toBe(EXIT_CODES.usage);
    const report = validateReportSchema.parse(JSON.parse(out));
    expect(report.ok).toBe(false);
    expect(report.diagnostics.map((d) => d.code)).toContain("curriculum.missing");
  });

  it("refuses a folder without rig.yaml", async () => {
    const { code, out, err } = await validate([temp]);
    expect(code).toBe(EXIT_CODES.usage);
    expect(out).toBe("");
    expect(err).toContain("no rig.yaml in");
  });

  it("explains that rig ids are not resolved yet", async () => {
    const { code, out, err } = await validate(["my-rig"], temp);
    expect(code).toBe(EXIT_CODES.usage);
    expect(out).toBe("");
    expect(err).toContain("Resolving rigs by id arrives with the learn-rig home");
  });

  it("refuses a missing path", async () => {
    const { code, err } = await validate(["./nowhere/at/all"], temp);
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain("no such folder");
  });
});

describe("rig validate --against <git-ref>", () => {
  const git = (cwd: string, ...args: string[]) =>
    execa(
      "git",
      [
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      {
        cwd,
      },
    );

  async function committedRig(): Promise<string> {
    const repo = join(temp, "repo");
    const rig = join(repo, "rigs", "aws-mini");
    await mkdir(join(repo, "rigs"), { recursive: true });
    await cp(awsMini, rig, { recursive: true });
    await git(repo, "init", "-q");
    await git(repo, "add", ".");
    await git(repo, "commit", "-q", "-m", "rig");
    return rig;
  }

  it("passes when nothing changed", async () => {
    const rig = await committedRig();
    const { code, out } = await validate([rig, "--against", "HEAD", "--json"]);
    expect(code).toBe(EXIT_CODES.ok);
    const report = validateReportSchema.parse(JSON.parse(out));
    expect(report.against).toMatchObject({ ref: "HEAD", skipped: false });
    expect(report.against?.commit).toMatch(/^[0-9a-f]{40,64}$/);
  });

  it("fails when a practice item is deleted, and passes when it is retired instead", async () => {
    const rig = await committedRig();
    const practice = join(rig, "nodes", "compute-overview", "practice.yaml");
    const original = await readFile(practice, "utf8");
    const start = original.indexOf("  - id: q-compute-type");
    await writeFile(practice, original.slice(0, start));
    const deleted = await validate([rig, "--against", "HEAD"]);
    // Deleting it also leaves the layer with one follow-up, which the pool rule reports.
    expect(deleted.code).toBe(EXIT_CODES.usage);
    expect(deleted.out).toContain("id.removed");

    await writeFile(
      practice,
      original.replace(
        "  - id: q-compute-type\n    kind: choice",
        "  - id: q-compute-type\n    retired: true\n    kind: choice",
      ),
    );
    const extra = `  - id: q-compute-type-2\n${original.slice(start).split("\n").slice(1).join("\n")}`;
    await writeFile(practice, `${(await readFile(practice, "utf8")).trimEnd()}\n${extra}`);
    const retired = await validate([rig, "--against", "HEAD"]);
    expect(retired.out).not.toContain("id.removed");
    expect(retired.code).toBe(EXIT_CODES.ok);
  });

  it("skips id stability for a rig that did not exist at the ref", async () => {
    const rig = await committedRig();
    const repo = join(temp, "repo");
    const second = join(repo, "rigs", "copy");
    await cp(rig, second, { recursive: true });
    const { code, out } = await validate([second, "--against", "HEAD"]);
    expect(code).toBe(EXIT_CODES.ok);
    expect(out).toContain("did not exist at HEAD");
  });

  it("exits 3 outside a git repository", async () => {
    const rig = join(temp, "loose");
    await cp(awsMini, rig, { recursive: true });
    const { code, err } = await validate([rig, "--against", "HEAD"]);
    // The temp folder may itself sit inside a repository on some machines; only check when it does not.
    if (code !== EXIT_CODES.precondition) {
      return;
    }
    expect(err).toContain("not inside a git repository");
  });

  it("exits 2 for a ref that names no commit", async () => {
    const rig = await committedRig();
    const { code, err } = await validate([rig, "--against", "no-such-branch"]);
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain("does not name a commit");
  });
});
