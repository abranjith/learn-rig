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

/** A git config with a test identity and no signing, in a fresh temp folder. */
export function isolatedGitEnv(identity = true): Record<string, string> {
  const root = tempDir("learn-rig-cli-git-");
  const config = join(root, "gitconfig");
  writeFileSync(
    config,
    `${identity ? "[user]\n\tname = Test Runner\n\temail = runner@example.com\n" : "[user]\n\tuseConfigOnly = true\n"}[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n`,
  );
  return { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
}

/** Copies a paper rig into a temp folder outside any repository (no `git init`). */
export function looseRig(rig: "swimming-mini" | "aws-mini" = "swimming-mini"): GitRig {
  const root = tempDir("learn-rig-cli-repo-");
  const config = join(root, "gitconfig");
  writeFileSync(
    config,
    "[user]\n\tname = Test Runner\n\temail = runner@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n",
  );
  const env = { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  const rigDir = join(root, rig);
  cpSync(join(FIXTURES, rig), rigDir, { recursive: true });
  // No hidden console per call (execa's default): it costs ~30 ms a call on Windows.
  const git = async (...args: string[]) =>
    (await execa("git", args, { cwd: rigDir, env, extendEnv: true, windowsHide: false })).stdout;
  return { rigDir, env, git };
}

/** Copies a paper rig into its own fresh git repository and commits it. */
export async function gitRig(rig: "swimming-mini" | "aws-mini" = "swimming-mini"): Promise<GitRig> {
  const { rigDir, env, git } = looseRig(rig);
  await git("init", "-q");
  await git("add", "-A");
  await git("commit", "-qm", "rig");
  return { rigDir, env, git };
}
