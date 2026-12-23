import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { PipelineError } from "../pipeline/context.js";
import { commitTask, inspectRepo, type Repo, statusPaths } from "./repo.js";
import { clip, type GitEnv, runGit } from "./run.js";

/**
 * Makes a rig folder its own git repository (FEAT-005 D3), only ever with the user's consent:
 * the `--git-init` flag, the `git-init always` setting or a "yes" at a prompt. Shared by
 * `rig new` (an empty folder) and the git-init flag on an existing rig (one commit of its files).
 */

/** Version of the git-init step, in its commit's `Rig-Op-Version`. */
export const GIT_INIT_VERSION = "1.0.0";

/** Most stray paths named in the refusal message. */
const MAX_LISTED = 20;

/** The files a node folder may hold, as the contract's loader classifies them. */
const NODE_FILE = /^nodes\/[^/]+\/(?:L\d\.md|practice\.yaml|sources\.yaml|bridges\/[^/]+\.md)$/;
/** A kind proposal: a markdown file directly under `proposals/`. */
const PROPOSAL_FILE = /^proposals\/[^/]+\.md$/;
/** A hand-graded calibration file (Rig Contract 1.2, FEAT-012 D9): `calibration/<scenario>.yaml`. */
const CALIBRATION_FILE = /^calibration\/[^/]+\.yaml$/;

/**
 * True for a rig-relative path that belongs to a rig (the only files git-init commits): the
 * root files, node files the loader knows, kind proposals and calibration files. Anything else, such as an
 * editor's draft inside a node folder, is stray.
 */
export function isRigFile(path: string): boolean {
  return (
    path === "rig.yaml" ||
    path === "curriculum.yaml" ||
    path === "research.yaml" ||
    path === "README.md" ||
    path === "LICENSE" ||
    path === ".gitignore" ||
    NODE_FILE.test(path) ||
    PROPOSAL_FILE.test(path) ||
    CALIBRATION_FILE.test(path)
  );
}

/** The refusal for files that are not part of a rig (exit 2). */
export function strayFilesMessage(rigDir: string, stray: readonly string[]): string {
  const shown = stray.slice(0, MAX_LISTED).join(", ");
  const more = stray.length > MAX_LISTED ? ` (and ${stray.length - MAX_LISTED} more)` : "";
  return `${rigDir} holds files that are not part of a rig: ${shown}${more}. Move them out, or list them in the rig's .gitignore, then run the command again.`;
}

export interface InitRigOptions {
  /** Commit the rig's files in one commit (an existing rig); false for `rig new`'s empty folder. */
  readonly commitExisting: boolean;
  readonly env?: GitEnv;
  /** `Rig-Job` of the git-init commit. */
  readonly jobId?: string;
  /** The rig's human id, for the commit subject. */
  readonly rigId?: string;
}

export interface InitRigResult {
  readonly repo: Repo;
  /** The git-init commit; null when nothing was committed. */
  readonly commit: string | null;
  /** Rig files the commit holds (rig-relative). */
  readonly files: readonly string[];
}

/** The files git would see in a fresh repository at `rigDir` (the rig's `.gitignore` applies). */
async function visibleFiles(repo: Repo): Promise<string[]> {
  return (await statusPaths(repo)).sort();
}

/**
 * `git init` in the rig folder (argument arrays; the user's `init.defaultBranch` applies). With
 * `commitExisting`, then commits the rig's files, pathspec-limited, with `Rig-Op: git-init`
 * trailers. A folder holding anything that is not a rig file (and not ignored) is refused with
 * exit 2: the new `.git` is removed and nothing is committed.
 */
export async function initRigRepository(
  rigDir: string,
  options: InitRigOptions,
): Promise<InitRigResult> {
  const env = options.env === undefined ? {} : { env: options.env };
  const init = await runGit(rigDir, ["init", "-q"], env);
  if (init.exitCode !== 0) {
    throw new PipelineError(3, [`git init failed in ${rigDir}: ${clip(init.stderr)}`]);
  }
  const removeGit = () => rm(join(rigDir, ".git"), { recursive: true, force: true, maxRetries: 3 });
  try {
    const inspection = await inspectRepo(rigDir, env);
    const repo = inspection.repo;
    if (repo === undefined) {
      throw new PipelineError(
        3,
        inspection.problems.map((problem) => problem.message),
      );
    }
    if (!options.commitExisting) {
      return { repo, commit: null, files: [] };
    }
    const identity = inspection.problems.find((problem) => problem.code === "no_identity");
    if (identity !== undefined) {
      throw new PipelineError(3, [identity.message]);
    }
    const files = await visibleFiles(repo);
    const stray = files.filter((path) => !isRigFile(path));
    if (stray.length > 0) {
      throw new PipelineError(2, [strayFilesMessage(rigDir, stray)]);
    }
    const commit = await commitTask(repo, {
      paths: files,
      subject: `rig git-init: ${options.rigId ?? "rig"}`,
      trailers: {
        "Rig-Op": "git-init",
        "Rig-Op-Version": GIT_INIT_VERSION,
        ...(options.jobId === undefined ? {} : { "Rig-Job": options.jobId }),
        "Rig-Scope": "rig",
      },
    });
    return { repo, commit, files };
  } catch (cause) {
    await removeGit();
    throw cause;
  }
}

/** Every file of the folder that `initRigRepository` would commit, and those it would refuse. */
export async function previewRigFiles(
  rigDir: string,
  options: { readonly env?: GitEnv; readonly tmpDir: string },
): Promise<{ readonly files: readonly string[]; readonly stray: readonly string[] }> {
  // Ask git in a throwaway repository whose work tree is the rig folder, so the rig's own
  // `.gitignore` applies and the rig folder itself is not touched.
  const gitDir = await mkdtemp(join(options.tmpDir, "learn-rig-preview-"));
  const env = {
    ...(options.env ?? {}),
    GIT_DIR: gitDir,
    GIT_WORK_TREE: rigDir,
  };
  try {
    await runGit(rigDir, ["init", "-q", "--bare", gitDir], { env: options.env ?? {} });
    const status = await runGit(
      rigDir,
      ["-c", "core.bare=false", "status", "--porcelain=v1", "-z", "--untracked-files=all"],
      { env },
    );
    const files = status.stdout
      .split("\0")
      .filter((record) => record.length > 3)
      .map((record) => record.slice(3))
      .sort();
    return { files: files.filter(isRigFile), stray: files.filter((path) => !isRigFile(path)) };
  } finally {
    await rm(gitDir, { recursive: true, force: true, maxRetries: 3 });
  }
}
