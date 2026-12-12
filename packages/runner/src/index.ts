/** Package name, exported so dependants can prove the workspace link resolves. */
export const packageName = "@learn-rig/runner";

export {
  createGitRefReader,
  findRepoRoot,
  GitError,
  resolveCommit,
  rigPathInRepo,
} from "./git/rig-at-ref.js";
