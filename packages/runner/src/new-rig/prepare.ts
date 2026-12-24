import { existsSync } from "node:fs";
import { mkdir, readdir, realpath, rm, rmdir, stat } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { isReusableRigFolder } from "@learn-rig/contract/node";
import semver from "semver";
import { initRigRepository } from "../git/init.js";
import { MIN_GIT_VERSION } from "../git/repo.js";
import { type GitEnv, runGit } from "../git/run.js";
import type { PipelineProblem } from "../pipeline/context.js";

/**
 * The rig folder of an op that creates a rig (`rig new`, FEAT-005 TASK-004): checks that run
 * before anything is created, creating the folder (and a repository, only with consent), and
 * undoing that when the job made no commit.
 */

/**
 * The user's consent to `git init` (FEAT-005 D3): `yes` (the git-init flag or the setting
 * `always`), `no` (the no-git-init flag, or no way to ask) or `ask` (the caller prompts).
 */
export type GitConsent = "yes" | "no" | "ask";

export interface RigFolderPlan {
  readonly dir: string;
  /** The folder does not exist yet. */
  readonly createFolder: boolean;
  /** `git init` will run in the folder (consent given, no repository around it). */
  readonly gitInit: boolean;
  /** No repository around the folder and consent is `ask`: the caller must prompt first. */
  readonly needsConsent: boolean;
  /** The repository that will hold the rig: an existing one around it, or the new one. */
  readonly repoRoot: string | undefined;
  /** The rig folder inside that repository (forward slashes, "" for its root). */
  readonly rigPath: string;
  /** Informational lines (never errors). */
  readonly notes: readonly string[];
  /** Exit 2 (usage) or 3 (precondition) problems; nothing may be created when any is present. */
  readonly problems: readonly PipelineProblem[];
}

/** What `prepareRigFolder` created, so `cleanupRigFolder` removes exactly that. */
export interface PreparedRigFolder {
  readonly dir: string;
  readonly createdFolder: boolean;
  readonly createdGit: boolean;
}

/** Why `rig new` stops when the folder would be outside any repository without consent. */
export function noConsentMessage(dir: string): string {
  return `${dir} is not inside a git repository. learn-rig commits every change so it can be undone; pass --git-init (or set \`rig config set git-init always\`) to make the rig its own repository, or create it inside an existing one`;
}

/** The nearest folder that exists, starting with `dir` itself. */
async function nearestExisting(dir: string): Promise<string> {
  let current = resolve(dir);
  for (;;) {
    if (existsSync(current)) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return current;
    }
    current = parent;
  }
}

function parseGitVersion(text: string): string | undefined {
  const match = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  return match === null ? undefined : `${match[1]}.${match[2]}.${match[3] ?? "0"}`;
}

function notEmpty(target: string): PipelineProblem {
  return {
    exitCode: 2,
    message: `${target} already exists and is not empty`,
    code: "folder_taken",
  };
}

/** Whether `dir` is the root of a repository without any commit. */
async function isUnusedRepository(dir: string, env: { readonly env?: GitEnv }): Promise<boolean> {
  const top = await runGit(dir, ["rev-parse", "--show-toplevel"], env);
  if (top.exitCode !== 0 || (await realpath(top.stdout.trim())) !== (await realpath(dir))) {
    return false;
  }
  // Commits on other branches count too.
  const refs = await runGit(dir, ["for-each-ref", "--count=1"], env);
  const head = await runGit(dir, ["rev-parse", "--verify", "--quiet", "HEAD"], env);
  return head.exitCode !== 0 && refs.exitCode === 0 && refs.stdout.trim() === "";
}

/**
 * Checks a new rig's folder before the interview and before anything is created (FEAT-005 fix
 * 2): the folder is absent or empty (or holds only a `.git` without commits), git is new enough and knows who the user is, and the
 * folder is inside a repository or the user consents to `git init`. Reads only.
 */
export async function planRigFolder(
  dir: string,
  options: { readonly gitInit: GitConsent; readonly env?: GitEnv; readonly flagGiven?: boolean },
): Promise<RigFolderPlan> {
  const target = resolve(dir);
  const problems: PipelineProblem[] = [];
  const notes: string[] = [];
  let createFolder = true;
  let hasGit = false;
  const info = await stat(target).catch(() => undefined);
  if (info !== undefined) {
    createFolder = false;
    if (!info.isDirectory()) {
      problems.push({
        exitCode: 2,
        message: `${target} exists and is a file, not a folder`,
        code: "folder_taken",
      });
    } else {
      const entries = await readdir(target);
      hasGit = entries.length > 0;
      if (!isReusableRigFolder(entries)) {
        problems.push(notEmpty(target));
      }
    }
  }
  const base = { dir: target, createFolder, gitInit: false, needsConsent: false, rigPath: "" };
  if (problems.length > 0) {
    return { ...base, repoRoot: undefined, notes, problems };
  }

  const env = options.env === undefined ? {} : { env: options.env };
  const anchor = await nearestExisting(target);
  const version = await runGit(anchor, ["--version"], env);
  const gitVersion = version.missing ? undefined : parseGitVersion(version.stdout);
  if (version.missing) {
    problems.push({
      exitCode: 3,
      code: "git_missing",
      message: "git is not installed or not on PATH; install git 2.30 or newer",
    });
  } else if (gitVersion === undefined || semver.lt(gitVersion, MIN_GIT_VERSION)) {
    problems.push({
      exitCode: 3,
      code: "git_old",
      message: `git ${gitVersion ?? "(unknown version)"} is too old; learn-rig needs git ${MIN_GIT_VERSION} or newer`,
    });
  }
  if (problems.length > 0) {
    return { ...base, repoRoot: undefined, notes, problems };
  }

  // A killed run can leave a repository without commits. Any other is somebody's work.
  if (hasGit && !(await isUnusedRepository(target, env))) {
    problems.push(notEmpty(target));
    return { ...base, repoRoot: undefined, notes, problems };
  }

  const author = await runGit(anchor, ["var", "GIT_AUTHOR_IDENT"], env);
  const committer = await runGit(anchor, ["var", "GIT_COMMITTER_IDENT"], env);
  if (author.exitCode !== 0 || committer.exitCode !== 0) {
    problems.push({
      exitCode: 3,
      code: "git_identity",
      message:
        'git does not know who you are; run `git config --global user.name "Your Name"` and `git config --global user.email you@example.com`',
    });
  }

  const top = await runGit(anchor, ["rev-parse", "--show-toplevel"], env);
  const around = top.exitCode === 0 ? await realpath(top.stdout.trim()) : undefined;
  if (around !== undefined) {
    if (options.gitInit === "yes" && options.flagGiven === true) {
      notes.push(`already inside the repository ${around}; not creating another`);
    }
    const realDir = resolve(await realpath(anchor), relative(anchor, target));
    const rigPath = relative(around, realDir).split(sep).join("/");
    return { ...base, repoRoot: around, rigPath, notes, problems };
  }
  if (options.gitInit === "no") {
    problems.push({ exitCode: 3, message: noConsentMessage(target), code: "git_consent" });
    return { ...base, repoRoot: undefined, notes, problems };
  }
  if (options.gitInit === "ask") {
    return { ...base, needsConsent: true, repoRoot: target, notes, problems };
  }
  return { ...base, gitInit: true, repoRoot: target, notes, problems };
}

/** Lines a dry run prints about the folder plan. */
export function describeFolderPlan(plan: RigFolderPlan): string[] {
  const lines: string[] = [];
  if (plan.createFolder) {
    lines.push(`would create ${plan.dir}`);
  }
  if (plan.gitInit) {
    lines.push(`would run git init in ${plan.dir}`);
  } else if (plan.repoRoot !== undefined && !plan.needsConsent) {
    lines.push(`would commit to the repository ${plan.repoRoot}`);
  }
  lines.push(...plan.notes);
  return lines;
}

/**
 * Creates the planned folder, and runs `git init` in it when the plan says so. Call only after
 * the plan has no problems and any consent was given.
 */
export async function prepareRigFolder(
  plan: RigFolderPlan,
  options: { readonly env?: GitEnv } = {},
): Promise<PreparedRigFolder> {
  if (plan.problems.length > 0 || plan.needsConsent) {
    throw new Error("the rig folder plan is not ready to apply");
  }
  await mkdir(plan.dir, { recursive: true });
  const prepared = { dir: plan.dir, createdFolder: plan.createFolder, createdGit: false };
  if (!plan.gitInit) {
    return prepared;
  }
  try {
    await initRigRepository(plan.dir, {
      commitExisting: false,
      ...(options.env === undefined ? {} : { env: options.env }),
    });
  } catch (cause) {
    await cleanupRigFolder(prepared, { committed: false });
    throw cause;
  }
  return { ...prepared, createdGit: true };
}

/**
 * Undoes `prepareRigFolder` when the job made no commit: removes the `.git` it initialized and
 * the folder if it created it, and nothing else. A folder holding anything besides that `.git`
 * is left alone; the returned warning says so.
 */
export async function cleanupRigFolder(
  prepared: PreparedRigFolder,
  outcome: { readonly committed: boolean },
): Promise<string[]> {
  if (outcome.committed || !existsSync(prepared.dir)) {
    return [];
  }
  const entries = (await readdir(prepared.dir)).filter(
    (name) => !(prepared.createdGit && name === ".git"),
  );
  if (entries.length > 0) {
    return [`${prepared.dir} is not empty (${entries.slice(0, 5).join(", ")}); left it as it is`];
  }
  if (prepared.createdGit) {
    await rm(`${prepared.dir}${sep}.git`, { recursive: true, force: true, maxRetries: 3 });
  }
  if (prepared.createdFolder) {
    await rmdir(prepared.dir).catch(() => undefined);
  }
  return [];
}
