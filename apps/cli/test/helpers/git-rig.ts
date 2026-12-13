import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { tempDir } from "./io.js";

const FIXTURES = fileURLToPath(new URL("../../../../fixtures/rigs/", import.meta.url));

export interface GitRig {
  readonly rigDir: string;
  /** Git variables to put in the CLI's env (isolated identity, no signing). */
  readonly env: Record<string, string>;
  git(...args: string[]): Promise<string>;
}

/** Copies a paper rig into its own fresh git repository and commits it. */
export async function gitRig(rig: "swimming-mini" | "aws-mini" = "swimming-mini"): Promise<GitRig> {
  const root = tempDir("learn-rig-cli-repo-");
  const config = join(root, "gitconfig");
  writeFileSync(
    config,
    "[user]\n\tname = Test Runner\n\temail = runner@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n",
  );
  const env = { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  const rigDir = join(root, rig);
  cpSync(join(FIXTURES, rig), rigDir, { recursive: true });
  const git = async (...args: string[]) =>
    (await execa("git", args, { cwd: rigDir, env, extendEnv: true })).stdout;
  await git("init", "-q");
  await git("add", "-A");
  await git("commit", "-qm", "rig");
  return { rigDir, env, git };
}
