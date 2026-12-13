import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isRigRelativePath } from "../git/repo.js";
import { findRepoRoot } from "../git/rig-at-ref.js";
import type { Logger } from "../job/logger.js";
import { PipelineError } from "./context.js";

/**
 * A task's staging folder (plan §7): a fresh temporary folder outside any repository, where
 * the agent works. It is removed when the task ends, whatever happened, unless kept for
 * debugging (`RIG_KEEP_STAGING=1`).
 */
export async function withStaging<T>(
  options: {
    readonly tmpDir: string;
    readonly jobId: string;
    readonly taskId: string;
    readonly keep?: boolean;
    readonly logger: Logger;
  },
  fn: (dir: string) => Promise<T>,
): Promise<T> {
  await mkdir(options.tmpDir, { recursive: true });
  const dir = await mkdtemp(join(options.tmpDir, `learn-rig-${options.jobId}-${options.taskId}-`));
  try {
    if ((await findRepoRoot(dir)) !== null) {
      throw new PipelineError(3, [
        `the staging folder ${dir} is inside a git repository; point TMPDIR (or TEMP) at a folder outside any repository`,
      ]);
    }
    return await fn(dir);
  } finally {
    if (options.keep === true) {
      options.logger.warn({ staging: dir }, `kept the staging folder ${dir}`);
    } else {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}

/** Writes an op's staged files; paths must be relative, forward-slash, without `..`. */
export async function writeStagedFiles(
  dir: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    if (!isRigRelativePath(path)) {
      throw new Error(`an op staged a file at ${path}, which is not a relative path`);
    }
    const target = join(dir, ...path.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
  }
}

/** Reads a staging-relative file the agent wrote; undefined when it is absent or not a path. */
export async function readStagedFile(dir: string, path: string): Promise<string | undefined> {
  if (!isRigRelativePath(path)) {
    return undefined;
  }
  try {
    return await readFile(join(dir, ...path.split("/")), "utf8");
  } catch {
    return undefined;
  }
}
