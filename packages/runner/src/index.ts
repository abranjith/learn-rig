/** Package name, exported so dependants can prove the workspace link resolves. */
export const packageName = "@learn-rig/runner";

export {
  CLAUDE_CODE_ADAPTER_ID,
  CLAUDE_CODE_SUPPORTED_RANGE,
  type ClaudeCodeAdapter,
  type ClaudeCodeAdapterOptions,
  createClaudeCodeAdapter,
} from "./adapters/claude-code/index.js";
export * from "./agent/index.js";
export {
  type AgentAdapterId,
  createAgentAdapter,
  KNOWN_AGENT_ADAPTERS,
} from "./agent/registry.js";
export {
  createGitRefReader,
  findRepoRoot,
  GitError,
  resolveCommit,
  rigPathInRepo,
} from "./git/rig-at-ref.js";
