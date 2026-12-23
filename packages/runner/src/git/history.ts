import type { Repo } from "./repo.js";
import { type GitEnv, literal, runGit, runGitBytes } from "./run.js";

/**
 * Reading a rig's git history for `rig revert` (FEAT-004 D10): which commits a job made, which
 * rig files they touched, and what changed those files since.
 */

/** One commit in the rig's history and the job trailers it carries. */
export interface RigCommit {
  readonly commit: string;
  /** `Rig-Job` values (one for a runner commit, none for a user's). */
  readonly jobs: readonly string[];
  /** `Rig-Parent` values: the build or revision the job belongs to. */
  readonly parents: readonly string[];
  /** `Rig-Reverts` values. */
  readonly reverts: readonly string[];
}

const FIELD = "\x1f";
const RECORD = "\x1e";

function envOf(repo: Pick<Repo, "env">): { env?: GitEnv } {
  return repo.env === undefined ? {} : { env: repo.env };
}

/** Pathspecs for the rig folder: none when the rig is the repository root. */
function rigPathspec(repo: Repo): string[] {
  return repo.rigPath === "" ? [] : ["--", literal(repo.rigPath)];
}

function values(field: string | undefined): string[] {
  return (field ?? "")
    .split("\n")
    .map((value) => value.trim())
    .filter((value) => value !== "");
}

/** The commits reachable from HEAD that touch the rig folder, newest first. */
export async function rigHistory(repo: Repo): Promise<RigCommit[]> {
  const result = await runGit(
    repo.repoRoot,
    [
      "log",
      `--format=%H${FIELD}%(trailers:key=Rig-Job,valueonly)${FIELD}%(trailers:key=Rig-Reverts,valueonly)${FIELD}%(trailers:key=Rig-Parent,valueonly)${RECORD}`,
      "HEAD",
      ...rigPathspec(repo),
    ],
    envOf(repo),
  );
  if (result.exitCode !== 0) {
    // An unborn branch has no history.
    return [];
  }
  const commits: RigCommit[] = [];
  for (const record of result.stdout.split(RECORD)) {
    const [commit, jobs, reverts, parents] = record.replace(/^\n+/, "").split(FIELD);
    if (commit === undefined || commit.trim() === "") {
      continue;
    }
    commits.push({
      commit: commit.trim(),
      jobs: values(jobs),
      reverts: values(reverts),
      parents: values(parents),
    });
  }
  return commits;
}

/** The commits of one job, or of a parent's jobs, on the current branch, oldest first. */
export function findJobCommits(history: readonly RigCommit[], jobId: string): string[] {
  return history
    .filter((entry) => entry.jobs.includes(jobId) || entry.parents.includes(jobId))
    .map((entry) => entry.commit)
    .reverse();
}

/** The newest commit that reverts a job (a `Rig-Reverts` trailer naming it), if any. */
export function findRevertOf(history: readonly RigCommit[], jobId: string): string | undefined {
  return history.find((entry) => entry.reverts.includes(jobId))?.commit;
}

/**
 * The commits a revert undid. Undoing the undo brings them back and cancels the revert instead, so
 * the newest is looked at first.
 */
export function cancelledCommits(history: readonly RigCommit[]): Set<string> {
  const cancelled = new Set<string>();
  for (const { commit, reverts } of history) {
    if (cancelled.has(commit)) continue;
    for (const id of reverts) {
      for (const other of findJobCommits(history, id)) cancelled.add(other);
    }
  }
  return cancelled;
}

/** Commits that cancel each other out: what was undone, and every commit that undid something. */
export function undoneCommits(history: readonly RigCommit[]): Set<string> {
  const undone = cancelledCommits(history);
  for (const { commit, reverts } of history) {
    if (reverts.length > 0) undone.add(commit);
  }
  return undone;
}

/** The history without what was undone and what undid it, newest first. */
export function effectiveHistory(history: readonly RigCommit[]): RigCommit[] {
  const undone = undoneCommits(history);
  return history.filter(({ commit }) => !undone.has(commit));
}

/** Rig-relative path → the commits since `first` (inclusive) that touched it, newest first. */
export async function commitsByPath(repo: Repo, first: string): Promise<Map<string, string[]>> {
  const parent = await parentOf(repo, first);
  const prefix = repo.rigPath === "" ? "" : `${repo.rigPath}/`;
  const result = await runGit(
    repo.repoRoot,
    [
      "log",
      "--root",
      "--no-renames",
      "--name-only",
      "-z",
      `--format=${RECORD}%H`,
      parent === null ? "HEAD" : `${parent}..HEAD`,
      ...rigPathspec(repo),
    ],
    envOf(repo),
  );
  if (result.exitCode !== 0) {
    throw new Error(`git log failed: ${result.stderr.trim()}`);
  }
  const out = new Map<string, string[]>();
  for (const record of result.stdout.split(RECORD).slice(1)) {
    const [commit = "", ...paths] = record.split("\0").map((part) => part.replace(/^\n+/, ""));
    for (const path of paths) {
      if (path === "" || !path.startsWith(prefix)) continue;
      const key = path.slice(prefix.length);
      out.set(key, [...(out.get(key) ?? []), commit.trim()]);
    }
  }
  return out;
}

/** The object ids of rig files at commits, in the order asked; null where a file is missing. */
export async function blobIds(
  repo: Repo,
  files: readonly { readonly commit: string; readonly path: string }[],
): Promise<(string | null)[]> {
  if (files.length === 0) return [];
  const prefix = repo.rigPath === "" ? "" : `${repo.rigPath}/`;
  const result = await runGit(repo.repoRoot, ["cat-file", "--batch-check=%(objectname)"], {
    ...envOf(repo),
    input: `${files.map(({ commit, path }) => `${commit}:${prefix}${path}`).join("\n")}\n`,
  });
  const lines = result.stdout.split("\n");
  if (result.exitCode !== 0 || lines.length < files.length) {
    throw new Error(`git cat-file failed: ${result.stderr.trim()}`);
  }
  return files.map((_, index) =>
    /^[0-9a-f]{40,64}$/.exec(lines[index] ?? "") ? (lines[index] ?? "") : null,
  );
}

/** Rig-relative paths of the rig files the commits touched, sorted. */
export async function touchedPaths(repo: Repo, commits: readonly string[]): Promise<string[]> {
  const prefix = repo.rigPath === "" ? "" : `${repo.rigPath}/`;
  const paths = new Set<string>();
  for (const commit of commits) {
    const result = await runGit(
      repo.repoRoot,
      ["diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "--root", commit],
      envOf(repo),
    );
    if (result.exitCode !== 0) {
      throw new Error(`git diff-tree failed for ${commit}: ${result.stderr.trim()}`);
    }
    for (const path of result.stdout.split("\0")) {
      if (path !== "" && path.startsWith(prefix)) {
        paths.add(path.slice(prefix.length));
      }
    }
  }
  return [...paths].sort();
}

/** Rig-relative paths of every rig file at HEAD. */
export async function filesAtHead(repo: Repo): Promise<string[]> {
  const prefix = repo.rigPath === "" ? "" : `${repo.rigPath}/`;
  const result = await runGit(
    repo.repoRoot,
    ["ls-tree", "-r", "-z", "--name-only", "--full-tree", "HEAD", ...rigPathspec(repo)],
    envOf(repo),
  );
  if (result.exitCode !== 0) {
    throw new Error(`git ls-tree failed: ${result.stderr.trim()}`);
  }
  return result.stdout
    .split("\0")
    .filter((path) => path !== "" && path.startsWith(prefix))
    .map((path) => path.slice(prefix.length));
}

/** The first parent of a commit, or null for a root commit. */
export async function parentOf(repo: Repo, commit: string): Promise<string | null> {
  const result = await runGit(
    repo.repoRoot,
    ["rev-parse", "-q", "--verify", `${commit}^1^{commit}`],
    envOf(repo),
  );
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

/**
 * Commits since `first` (inclusive) that touched any of the rig paths, other than `exclude`
 * (the job's own commits), newest first. Commits outside the rig folder never count.
 */
export async function laterChanges(
  repo: Repo,
  first: string,
  paths: readonly string[],
  exclude: readonly string[],
): Promise<string[]> {
  if (paths.length === 0) {
    return [];
  }
  const parent = await parentOf(repo, first);
  const prefix = repo.rigPath === "" ? "" : `${repo.rigPath}/`;
  const result = await runGit(
    repo.repoRoot,
    [
      "log",
      "--format=%H",
      parent === null ? "HEAD" : `${parent}..HEAD`,
      "--",
      ...paths.map((path) => literal(`${prefix}${path}`)),
    ],
    envOf(repo),
  );
  if (result.exitCode !== 0) {
    throw new Error(`git log failed: ${result.stderr.trim()}`);
  }
  const skip = new Set(exclude);
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((commit) => commit !== "" && !skip.has(commit));
}

/** The bytes of a rig file at a commit, or undefined when it does not exist there. */
export async function readBlob(
  repo: Repo,
  commit: string,
  rigRelative: string,
): Promise<Uint8Array | undefined> {
  const prefix = repo.rigPath === "" ? "" : `${repo.rigPath}/`;
  const listed = await runGit(
    repo.repoRoot,
    ["ls-tree", "-z", "--full-tree", commit, "--", literal(`${prefix}${rigRelative}`)],
    envOf(repo),
  );
  const entry = listed.stdout.split("\0").find((line) => line !== "");
  if (listed.exitCode !== 0 || entry === undefined || !/^\d+ blob /.test(entry)) {
    return undefined;
  }
  const blob = await runGitBytes(
    repo.repoRoot,
    ["cat-file", "blob", `${commit}:${prefix}${rigRelative}`],
    envOf(repo),
  );
  if (blob.exitCode !== 0) {
    throw new Error(`cannot read ${rigRelative} at ${commit}: ${blob.stderr.trim()}`);
  }
  return blob.stdout;
}

/** `<short id> <subject>` for each commit, at most `max` of them plus a "… and n more" line. */
export async function describeCommits(
  repo: Repo,
  commits: readonly string[],
  max = 10,
): Promise<string[]> {
  const lines: string[] = [];
  for (const commit of commits.slice(0, max)) {
    const shown = await runGit(
      repo.repoRoot,
      ["show", "-s", "--format=%h %s", commit],
      envOf(repo),
    );
    lines.push(`  ${shown.exitCode === 0 ? shown.stdout.trim() : commit.slice(0, 7)}`);
  }
  if (commits.length > max) {
    lines.push(`  … and ${commits.length - max} more`);
  }
  return lines;
}
