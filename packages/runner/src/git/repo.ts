import { existsSync } from "node:fs";
import { realpath, rm, rmdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import semver from "semver";
import { rigPathInRepo } from "./rig-at-ref.js";
import { clip, type GitEnv, literal, runGit } from "./run.js";
import { formatCommitMessage, type Trailers } from "./trailers.js";

/** Oldest git the runner supports (`commit --only` with pathspecs, `%(trailers:…)`). */
export const MIN_GIT_VERSION = "2.30.0";

/** A repository that holds a rig, as the runner uses it. */
export interface Repo {
  readonly repoRoot: string;
  /** Shared by every worktree of the repository: the commit lock lives here. */
  readonly gitCommonDir: string;
  /** The rig folder inside the repository, forward slashes, "" for the root. */
  readonly rigPath: string;
  /** Extra environment for every git call. */
  readonly env?: GitEnv;
}

export interface RepoHead {
  /** Branch name, or null on a detached HEAD. */
  readonly branch: string | null;
  /** Commit id, or null on an unborn branch. */
  readonly commit: string | null;
}

export type RepoProblemCode =
  | "git_missing"
  | "git_too_old"
  | "not_in_repo"
  | "detached_head"
  | "operation_in_progress"
  | "no_identity"
  | "rig_ignored"
  | "rig_dirty";

/** A repository state that stops an op (exit 3). The message says how to fix it. */
export interface RepoProblem {
  readonly code: RepoProblemCode;
  readonly message: string;
}

export interface RepoInspection {
  readonly repo?: Repo;
  readonly head?: RepoHead;
  readonly gitVersion?: string;
  readonly problems: readonly RepoProblem[];
}

const OPERATION_MARKERS: readonly [string, string][] = [
  ["rebase-merge", "a rebase"],
  ["rebase-apply", "a rebase or `git am`"],
  ["MERGE_HEAD", "a merge"],
  ["CHERRY_PICK_HEAD", "a cherry-pick"],
  ["REVERT_HEAD", "a revert"],
  ["BISECT_LOG", "a bisect"],
];

/** A git commit or restore failed. */
export class GitCommitError extends Error {
  override readonly name = "GitCommitError";
}

/**
 * Why an op cannot run on a rig outside any repository, and the two ways to consent to making it
 * one (FEAT-005 D3): learn-rig commits every change so it can be undone, and never assumes.
 */
export function notInRepoMessage(rigDir: string): string {
  return `${rigDir} is not inside a git repository. learn-rig commits every change so it can be undone; pass --git-init (or set \`rig config set git-init always\`) to make the rig its own repository, or create it inside an existing one`;
}

/** Repo-relative path of a rig-relative path. */
export function repoPath(repo: Repo, rigRelative: string): string {
  return repo.rigPath === "" ? rigRelative : `${repo.rigPath}/${rigRelative}`;
}

/** True for a rig-relative path that stays inside the rig: no `..`, root, backslash or `.git`. */
export function isRigRelativePath(path: string): boolean {
  if (path === "" || path.includes("\\") || path.includes("\0") || path.startsWith("/")) {
    return false;
  }
  if (/^[A-Za-z]:/.test(path)) {
    return false;
  }
  const parts = path.split("/");
  return (
    parts.every((part) => part !== "" && part !== "." && part !== "..") && !parts.includes(".git")
  );
}

function parseGitVersion(text: string): string | undefined {
  const match = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  return match === null ? undefined : `${match[1]}.${match[2]}.${match[3] ?? "0"}`;
}

/** Reads HEAD: the branch (null when detached) and the commit (null when unborn). */
export async function readHead(repo: Pick<Repo, "repoRoot" | "env">): Promise<RepoHead> {
  const env = repo.env === undefined ? {} : { env: repo.env };
  const [symbolic, commit] = await Promise.all([
    runGit(repo.repoRoot, ["symbolic-ref", "-q", "HEAD"], env),
    runGit(repo.repoRoot, ["rev-parse", "-q", "--verify", "HEAD^{commit}"], env),
  ]);
  const branch =
    symbolic.exitCode === 0 ? symbolic.stdout.trim().replace(/^refs\/heads\//, "") : null;
  return { branch, commit: commit.exitCode === 0 ? commit.stdout.trim() : null };
}

/** Changed, staged or untracked paths under the given repo-relative pathspecs (porcelain v1). */
export async function statusPaths(
  repo: Repo,
  pathspecs: readonly string[] = [repo.rigPath === "" ? "." : repo.rigPath],
): Promise<string[]> {
  const result = await runGit(
    repo.repoRoot,
    [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignore-submodules=none",
      "--",
      ...pathspecs.map((path) => (path === "." ? path : literal(path))),
    ],
    repo.env === undefined ? {} : { env: repo.env },
  );
  if (result.exitCode !== 0) {
    throw new GitCommitError(`git status failed: ${clip(result.stderr)}`);
  }
  const out: string[] = [];
  const records = result.stdout.split("\0");
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] ?? "";
    if (record.length < 4) {
      continue;
    }
    out.push(record.slice(3));
    // A rename or copy record is followed by its source path.
    if (record[0] === "R" || record[0] === "C") {
      index += 1;
    }
  }
  return out;
}

/**
 * Checks the repository that holds `rigDir` before an op runs (plan §6 "Git safety"): git is
 * installed and new enough, the rig is in a repository on a branch, no rebase/merge/… is in
 * progress, a commit identity is set, the rig folder is not ignored and has no changes.
 */
export async function inspectRepo(
  rigDir: string,
  options: { readonly env?: GitEnv } = {},
): Promise<RepoInspection> {
  const env = options.env === undefined ? {} : { env: options.env };
  const problems: RepoProblem[] = [];
  const version = await runGit(rigDir, ["--version"], env);
  if (version.missing) {
    return {
      problems: [
        {
          code: "git_missing",
          message: "git is not installed or not on PATH; install git 2.30 or newer",
        },
      ],
    };
  }
  const gitVersion = parseGitVersion(version.stdout);
  if (gitVersion === undefined || semver.lt(gitVersion, MIN_GIT_VERSION)) {
    return {
      ...(gitVersion === undefined ? {} : { gitVersion }),
      problems: [
        {
          code: "git_too_old",
          message: `git ${gitVersion ?? "(unknown version)"} is too old; learn-rig needs git ${MIN_GIT_VERSION} or newer`,
        },
      ],
    };
  }
  const top = await runGit(rigDir, ["rev-parse", "--show-toplevel"], env);
  if (top.exitCode !== 0) {
    return {
      gitVersion,
      problems: [
        {
          code: "not_in_repo",
          message: notInRepoMessage(rigDir),
        },
      ],
    };
  }
  const repoRoot = await realpath(top.stdout.trim());
  const [common, rigPath] = await Promise.all([
    runGit(repoRoot, ["rev-parse", "--git-common-dir"], env),
    rigPathInRepo(repoRoot, rigDir),
  ]);
  const gitCommonDir = resolve(repoRoot, common.stdout.trim());
  const repo: Repo = {
    repoRoot,
    gitCommonDir,
    rigPath,
    ...(options.env === undefined ? {} : { env: options.env }),
  };

  // The remaining checks only read, so their git commands run side by side; the problems are
  // still reported in this order.
  const manifest = repoPath(repo, "rig.yaml");
  const [head, markers, author, committer, ignored, dirty] = await Promise.all([
    readHead(repo),
    runGit(
      repoRoot,
      ["rev-parse", ...OPERATION_MARKERS.flatMap(([name]) => ["--git-path", name])],
      env,
    ),
    runGit(repoRoot, ["var", "GIT_AUTHOR_IDENT"], env),
    runGit(repoRoot, ["var", "GIT_COMMITTER_IDENT"], env),
    // check-ignore takes path names, not pathspecs; "./" keeps a leading ":" from reading as magic.
    runGit(repoRoot, ["check-ignore", "-q", "--", `./${manifest}`], env),
    statusPaths(repo),
  ]);
  if (head.branch === null) {
    problems.push({
      code: "detached_head",
      message: "HEAD is detached; check out a branch (`git switch <branch>`) before running an op",
    });
  }

  const markerPaths = markers.stdout.split(/\r?\n/).filter((line) => line !== "");
  for (const [index, [, label]] of OPERATION_MARKERS.entries()) {
    const marker = markerPaths[index];
    if (marker !== undefined && existsSync(resolve(repoRoot, marker))) {
      problems.push({
        code: "operation_in_progress",
        message: `${label} is in progress in ${repoRoot}; finish or abort it first`,
      });
      break;
    }
  }

  if (author.exitCode !== 0 || committer.exitCode !== 0) {
    problems.push({
      code: "no_identity",
      message:
        'git does not know who you are; run `git config --global user.name "Your Name"` and `git config --global user.email you@example.com`',
    });
  }

  if (ignored.exitCode === 0) {
    problems.push({
      code: "rig_ignored",
      message: `the rig folder ${rigPath === "" ? "." : rigPath} is ignored by git (.gitignore); un-ignore it so its commits are kept`,
    });
  }

  if (dirty.length > 0) {
    const shown = dirty.slice(0, 10).map((path) => `  ${path}`);
    if (dirty.length > 10) {
      shown.push(`  … and ${dirty.length - 10} more`);
    }
    problems.push({
      code: "rig_dirty",
      message: `the rig has uncommitted changes; commit or discard them first:\n${shown.join("\n")}`,
    });
  }
  return { repo, head, gitVersion, problems };
}

/** The current HEAD commit, or null on an unborn branch. */
export async function headCommit(repo: Repo): Promise<string | null> {
  return (await readHead(repo)).commit;
}

async function trackedPaths(repo: Repo, repoPaths: readonly string[]): Promise<Set<string>> {
  if (repoPaths.length === 0) {
    return new Set();
  }
  const result = await runGit(
    repo.repoRoot,
    ["ls-files", "-z", "--", ...repoPaths.map(literal)],
    repo.env === undefined ? {} : { env: repo.env },
  );
  return new Set(result.stdout.split("\0").filter((path) => path !== ""));
}

const INDEX_LOCK_BACKOFF_MS = [200, 400, 800];

function isIndexLockError(stderr: string): boolean {
  return stderr.includes("index.lock") && /exists|File exists|Unable to create/i.test(stderr);
}

async function gitWithIndexRetry(
  repo: Repo,
  args: readonly string[],
  input?: string,
): ReturnType<typeof runGit> {
  for (let attempt = 0; ; attempt += 1) {
    const result = await runGit(repo.repoRoot, args, {
      ...(repo.env === undefined ? {} : { env: repo.env }),
      ...(input === undefined ? {} : { input }),
    });
    const wait = INDEX_LOCK_BACKOFF_MS[attempt];
    if (result.exitCode === 0 || wait === undefined || !isIndexLockError(result.stderr)) {
      return result;
    }
    await sleep(wait);
  }
}

function checkPaths(paths: readonly string[]): void {
  for (const path of paths) {
    if (!isRigRelativePath(path)) {
      throw new GitCommitError(`refusing to commit ${JSON.stringify(path)}: not inside the rig`);
    }
  }
}

export interface CommitRequest {
  /** Rig-relative paths (forward slashes) the commit may touch. */
  readonly paths: readonly string[];
  readonly subject: string;
  readonly trailers: Trailers;
}

/**
 * Commits exactly the given rig paths (plan critique #5): `git add -A` then
 * `git commit --only` with literal pathspecs, so files the user staged elsewhere are never
 * included. The user's hooks and signing apply. Returns the new commit id, or null when the
 * paths hold no change. Call it under the repository commit lock.
 */
export async function commitTask(repo: Repo, request: CommitRequest): Promise<string | null> {
  checkPaths(request.paths);
  const message = formatCommitMessage(request.subject, request.trailers);
  const all = [...new Set(request.paths.map((path) => repoPath(repo, path)))];
  const tracked = await trackedPaths(repo, all);
  const present = all.filter((path) => tracked.has(path) || existsSync(join(repo.repoRoot, path)));
  if (present.length === 0) {
    return null;
  }
  const specs = present.map(literal);
  const add = await gitWithIndexRetry(repo, ["add", "-A", "--", ...specs]);
  if (add.exitCode !== 0) {
    throw new GitCommitError(`git add failed: ${clip(add.stderr)}`);
  }
  const head = await headCommit(repo);
  if (head !== null) {
    const diff = await runGit(
      repo.repoRoot,
      ["diff", "--cached", "--quiet", head, "--", ...specs],
      repo.env === undefined ? {} : { env: repo.env },
    );
    if (diff.exitCode === 0) {
      return null;
    }
  }
  const commit = await gitWithIndexRetry(
    repo,
    ["commit", "--only", "--no-edit", "--quiet", "-F", "-", "--", ...specs],
    message,
  );
  if (commit.exitCode !== 0) {
    throw new GitCommitError(`git commit failed: ${clip(`${commit.stderr}\n${commit.stdout}`)}`);
  }
  const sha = await headCommit(repo);
  if (sha === null || sha === head) {
    throw new GitCommitError("git commit reported success but HEAD did not move");
  }
  return sha;
}

/** Removes folders a restore left empty, up to (not including) the rig folder. */
async function removeEmptyParents(repo: Repo, repoRelative: string): Promise<void> {
  const parts = repoRelative.split("/");
  const stop = repo.rigPath === "" ? 0 : repo.rigPath.split("/").length;
  for (let depth = parts.length - 1; depth > stop; depth -= 1) {
    try {
      await rmdir(join(repo.repoRoot, ...parts.slice(0, depth)));
    } catch {
      return;
    }
  }
}

/**
 * Puts rig paths back to HEAD: tracked files are checked out, files the task added are removed
 * from the index and the disk. Used when a commit fails after files were written, so a failed
 * task leaves the rig unchanged.
 */
export async function restorePaths(repo: Repo, paths: readonly string[]): Promise<void> {
  checkPaths(paths);
  const all = [...new Set(paths.map((path) => repoPath(repo, path)))];
  if (all.length === 0) {
    return;
  }
  const env = repo.env === undefined ? {} : { env: repo.env };
  const head = await headCommit(repo);
  const inHead = new Set<string>();
  if (head !== null) {
    const listed = await runGit(
      repo.repoRoot,
      ["ls-tree", "-r", "-z", "--name-only", head, "--", ...all.map(literal)],
      env,
    );
    for (const path of listed.stdout.split("\0")) {
      if (path !== "") {
        inHead.add(path);
      }
    }
  }
  const fresh = all.filter((path) => !inHead.has(path));
  if (fresh.length > 0) {
    await gitWithIndexRetry(repo, [
      "rm",
      "-q",
      "--cached",
      "--ignore-unmatch",
      "--",
      ...fresh.map(literal),
    ]);
    for (const path of fresh) {
      await rm(join(repo.repoRoot, path), { force: true });
      await removeEmptyParents(repo, path);
    }
  }
  const known = all.filter((path) => inHead.has(path));
  if (known.length > 0 && head !== null) {
    const checkout = await gitWithIndexRetry(repo, ["checkout", head, "--", ...known.map(literal)]);
    if (checkout.exitCode !== 0) {
      throw new GitCommitError(`git checkout failed: ${clip(checkout.stderr)}`);
    }
  }
}
