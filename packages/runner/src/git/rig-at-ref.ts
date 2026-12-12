import { realpath } from "node:fs/promises";
import { relative, sep } from "node:path";
import {
  type Diagnostic,
  MAX_RIG_FILES,
  type RigFileEntry,
  type RigReader,
  ROOT_FIELD,
  warning,
} from "@learn-rig/contract";
import { execa } from "execa";

/** Folders a rig reader never descends into (as in the file-system reader). */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([".git", "node_modules"]);

/** Thrown when git cannot answer (not installed, corrupt repository). */
export class GitError extends Error {
  override readonly name = "GitError";
}

async function git(cwd: string, args: readonly string[]) {
  return execa("git", args, { cwd, reject: false, stripFinalNewline: false, encoding: "utf8" });
}

/** The top folder of the git repository containing `dir`, or null when it is in none. */
export async function findRepoRoot(dir: string): Promise<string | null> {
  const result = await git(dir, ["rev-parse", "--show-toplevel"]);
  if (result.failed || result.exitCode !== 0) {
    return null;
  }
  return realpath(result.stdout.trim());
}

/**
 * Resolves a ref (branch, tag, `HEAD~1`, commit id) to a commit id, or null when it names no
 * commit. Refs that look like options are refused, so a ref can never become a git flag.
 */
export async function resolveCommit(repoRoot: string, ref: string): Promise<string | null> {
  if (ref === "" || ref.startsWith("-") || /[\0\r\n]/.test(ref)) {
    return null;
  }
  const result = await git(repoRoot, [
    "rev-parse",
    "--verify",
    "--quiet",
    "--end-of-options",
    `${ref}^{commit}`,
  ]);
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

/** The rig folder's path inside the repository, with forward slashes ("" for the root). */
export async function rigPathInRepo(repoRoot: string, rigDir: string): Promise<string> {
  const rel = relative(await realpath(repoRoot), await realpath(rigDir));
  return rel.split(sep).join("/");
}

/**
 * Reads a rig as it was at a commit. The loader sees the same rig-relative paths as from the
 * file system, so the same gates apply to the past state.
 */
export function createGitRefReader(options: {
  readonly repoRoot: string;
  /** Path of the rig folder inside the repository, forward slashes, "" for the root. */
  readonly rigPath: string;
  readonly commit: string;
}): RigReader {
  const { repoRoot, rigPath, commit } = options;
  const prefix = rigPath === "" ? "" : `${rigPath}/`;
  return {
    async list() {
      const args = ["ls-tree", "-r", "-l", "-z", "--full-tree", commit];
      if (rigPath !== "") {
        args.push("--", rigPath);
      }
      const result = await git(repoRoot, args);
      if (result.exitCode !== 0) {
        throw new GitError(`git ls-tree failed: ${result.stderr.trim()}`);
      }
      const files: RigFileEntry[] = [];
      const diagnostics: Diagnostic[] = [];
      for (const record of result.stdout.split("\0")) {
        // "<mode> <type> <object> <size>\t<path>"
        const tab = record.indexOf("\t");
        if (tab === -1) {
          continue;
        }
        const [, type, , size] = record.slice(0, tab).split(/\s+/);
        const path = record.slice(tab + 1);
        if (type !== "blob" || !path.startsWith(prefix)) {
          continue;
        }
        const rigRelative = path.slice(prefix.length);
        if (rigRelative.split("/").some((part) => SKIPPED_DIRS.has(part))) {
          continue;
        }
        if (files.length >= MAX_RIG_FILES) {
          diagnostics.push(
            warning(
              "rig.too-many-files",
              ".",
              ROOT_FIELD,
              `the rig has more than ${MAX_RIG_FILES} files; the rest are ignored`,
            ),
          );
          break;
        }
        files.push({ path: rigRelative, size: Number(size) });
      }
      files.sort((a, b) => (a.path < b.path ? -1 : 1));
      return { files, diagnostics };
    },
    async read(path) {
      if (path.split("/").includes("..") || path.startsWith("/")) {
        throw new GitError(`refusing to read ${path}: not a rig-relative path`);
      }
      const result = await git(repoRoot, ["cat-file", "blob", `${commit}:${prefix}${path}`]);
      if (result.exitCode !== 0) {
        throw new GitError(`cannot read ${path} at ${commit}: ${result.stderr.trim()}`);
      }
      return result.stdout;
    },
  };
}
