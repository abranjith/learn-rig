import { join } from "node:path";

/** Folders of a course that is being created, shared by the CLI, the runner and the server. */

/** Where a creation started by the app keeps its staging folders; `tmp` is the OS temp folder. */
export function newRigWorkDir(tmp: string, jobId: string): string {
  return join(tmp, `learn-rig-new-${jobId}`);
}

/**
 * Whether a folder with these entries can become a new course: it is empty, or holds only the
 * `.git` that a killed run left. The caller still checks that the repository has no commits.
 */
export function isReusableRigFolder(entries: readonly string[]): boolean {
  return entries.every((name) => name === ".git");
}
