import { access, readdir } from "node:fs/promises";
import { join } from "node:path";

/** Result of running one `rig` command. */
export interface CliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ValidateFixturesDeps {
  /** Repository-relative folders under fixtures/rigs/ that contain a rig manifest. */
  listRigs(): Promise<readonly string[]>;
  /** Runs the built `rig` CLI with an argument array (never a command string). */
  runCli(args: readonly string[]): Promise<CliResult>;
  readonly stdout: { write(chunk: string): unknown };
  readonly stderr: { write(chunk: string): unknown };
}

/** A `validate` entry in the Commands section of `rig --help`. */
const VALIDATE_LISTED = /^\s+validate\b/m;

/**
 * Validates every paper rig with `rig validate <rig> --json`.
 * Returns 0 when all pass or none exist, 1 when any fails or `rig validate` is unavailable.
 */
export async function validateFixtures(deps: ValidateFixturesDeps): Promise<number> {
  const rigs = [...(await deps.listRigs())].sort();
  if (rigs.length === 0) {
    deps.stdout.write("0 paper rigs found.\n");
    return 0;
  }

  const help = await deps.runCli(["--help"]);
  if (help.exitCode !== 0 || !VALIDATE_LISTED.test(help.stdout)) {
    deps.stderr.write(
      `rig validate not available: ${rigs.length} paper rig(s) exist but the CLI has no validate command. Run pnpm build first.\n`,
    );
    return 1;
  }

  const failed: string[] = [];
  for (const rig of rigs) {
    const result = await deps.runCli(["validate", rig, "--json"]);
    if (result.exitCode === 0) {
      deps.stdout.write(`pass  ${rig}\n`);
      continue;
    }
    failed.push(rig);
    deps.stdout.write(`FAIL  ${rig} (exit ${result.exitCode})\n`);
    const detail = `${result.stdout}${result.stderr}`.trim();
    if (detail.length > 0) {
      deps.stdout.write(`${detail.replace(/^/gm, "      ")}\n`);
    }
  }

  const passed = rigs.length - failed.length;
  deps.stdout.write(`${rigs.length} paper rigs: ${passed} passed, ${failed.length} failed.\n`);
  return failed.length === 0 ? 0 : 1;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lists the immediate subfolders of `fixturesDir` that contain `manifestFile`, as
 * `<prefix>/<name>` paths. A missing fixtures folder means no rigs.
 */
export async function findPaperRigs(
  fixturesDir: string,
  manifestFile: string,
  prefix = "fixtures/rigs",
): Promise<string[]> {
  if (!(await exists(fixturesDir))) {
    return [];
  }
  const rigs: string[] = [];
  for (const entry of await readdir(fixturesDir, { withFileTypes: true })) {
    if (entry.isDirectory() && (await exists(join(fixturesDir, entry.name, manifestFile)))) {
      rigs.push(`${prefix}/${entry.name}`);
    }
  }
  return rigs;
}
