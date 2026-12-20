import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type GitEnv, runGit } from "../../src/git/run.js";

export const FIXTURES = fileURLToPath(new URL("../../../../fixtures/rigs/", import.meta.url));

export type PaperRig = "aws-mini" | "spanish-mini" | "swimming-mini";

/** Where the rig lives (memory: rigs work from any location). */
export type RigLayout = "parent-repo" | "own-repo" | "library";
export const LAYOUTS: readonly RigLayout[] = ["parent-repo", "own-repo", "library"];

export interface TempRig {
  /** Temp folder holding everything; removed by `cleanup`. */
  readonly root: string;
  readonly rigDir: string;
  readonly repoRoot: string;
  /** Git environment isolated from the user's own config (identity, no signing, no hooks). */
  readonly env: GitEnv;
  git(...args: string[]): Promise<string>;
  cleanup(): Promise<void>;
}

/** A git config with a test identity, no signing and LF line endings. */
async function isolatedEnv(root: string, identity: boolean): Promise<GitEnv> {
  const config = join(root, "gitconfig");
  const lines = [
    "[commit]",
    "\tgpgsign = false",
    "[init]",
    "\tdefaultBranch = main",
    "[core]",
    "\tautocrlf = false",
  ];
  if (identity) {
    lines.push("[user]", "\tname = Test Runner", "\temail = runner@example.com");
  } else {
    lines.push("[user]", "\tuseConfigOnly = true");
  }
  await writeFile(config, `${lines.join("\n")}\n`);
  return { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
}

export interface TempRigOptions {
  readonly layout?: RigLayout;
  /** Commit the rig (default true). */
  readonly commit?: boolean;
  /** Give git a commit identity (default true). */
  readonly identity?: boolean;
  /** Create the repository at all (default true). */
  readonly repo?: boolean;
}

/** Runs git and returns stdout without its final newline; throws when git fails. */
export async function gitOrThrow(
  cwd: string,
  env: GitEnv,
  args: readonly string[],
): Promise<string> {
  const result = await runGit(cwd, args, { env });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${result.exitCode}): ${result.stderr.trim()}`);
  }
  return result.stdout.replace(/\r?\n$/, "");
}

/** Copies a paper rig into a fresh temp repository in the given layout. */
export async function makeTempRig(rig: PaperRig, options: TempRigOptions = {}): Promise<TempRig> {
  const layout = options.layout ?? "own-repo";
  const root = await realpath(await mkdtemp(join(tmpdir(), "learn-rig-repo-")));
  const env = await isolatedEnv(root, options.identity ?? true);
  let repoRoot: string;
  let rigDir: string;
  switch (layout) {
    case "parent-repo":
      repoRoot = join(root, "project");
      rigDir = join(repoRoot, "rigs", rig);
      break;
    case "own-repo":
      repoRoot = join(root, rig);
      rigDir = repoRoot;
      break;
    case "library":
      repoRoot = join(root, "home", "rigs", rig);
      rigDir = repoRoot;
      break;
  }
  await mkdir(rigDir, { recursive: true });
  await cp(join(FIXTURES, rig), rigDir, { recursive: true });
  const git = (...args: string[]) => gitOrThrow(repoRoot, env, args);
  if (options.repo !== false) {
    await git("init", "-q");
    if (layout === "parent-repo") {
      await writeFile(join(repoRoot, "README.md"), "a project that also holds a rig\n");
      await mkdir(join(repoRoot, "src"), { recursive: true });
      await writeFile(join(repoRoot, "src", "app.txt"), "app\n");
    }
    if (options.commit !== false) {
      if (options.identity === false) {
        const who = ["-c", "user.name=x", "-c", "user.email=x@example.com"];
        await git(...who, "add", "-A");
        await git(...who, "commit", "-q", "-m", "init");
      } else {
        await git("add", "-A");
        await git("commit", "-q", "-m", "init");
      }
    }
  }
  return {
    root,
    rigDir,
    repoRoot,
    env,
    git,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}
