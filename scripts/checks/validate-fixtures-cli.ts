import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RIG_MANIFEST_FILE } from "@learn-rig/contract";
import { execa } from "execa";
import { findPaperRigs, validateFixtures } from "./validate-fixtures.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const fixturesDir = join(repoRoot, "fixtures", "rigs");
const cliEntry = join(repoRoot, "apps", "cli", "dist", "bin.js");

process.exitCode = await validateFixtures({
  listRigs: () => findPaperRigs(fixturesDir, RIG_MANIFEST_FILE),
  async runCli(args) {
    const result = await execa(process.execPath, [cliEntry, ...args], {
      cwd: repoRoot,
      reject: false,
    });
    return { exitCode: result.exitCode ?? 1, stdout: result.stdout, stderr: result.stderr };
  },
  stdout: process.stdout,
  stderr: process.stderr,
});
