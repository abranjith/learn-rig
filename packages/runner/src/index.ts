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
  findJobCommits,
  findRevertOf,
  laterChanges,
  parentOf,
  type RigCommit,
  readBlob,
  rigHistory,
  touchedPaths,
} from "./git/history.js";
// FEAT-004: the op pipeline and the parts every op reuses.
export {
  commitTask,
  GitCommitError,
  inspectRepo,
  MIN_GIT_VERSION,
  type Repo,
  type RepoHead,
  type RepoInspection,
  type RepoProblem,
  readHead,
  restorePaths,
  statusPaths,
} from "./git/repo.js";
export {
  createGitRefReader,
  findRepoRoot,
  GitError,
  resolveCommit,
  rigPathInRepo,
} from "./git/rig-at-ref.js";
export {
  formatTrailers,
  parseTrailers,
  TRAILER_KEYS,
  type TrailerKey,
  type Trailers,
} from "./git/trailers.js";
export { assignIds } from "./ids/assign.js";
export { reconcilePracticeItems } from "./ids/reconcile.js";
export { type IdAssignment, IdReservations } from "./ids/reserve.js";
export { toContentId } from "./ids/slug.js";
export { createJobIdFactory } from "./job/ids.js";
export { createJobLog, type JobLog, type JobLogDraft, jobLogPath } from "./job/log.js";
export {
  createLogger,
  isLogLevel,
  LOG_LEVELS,
  type Logger,
  type LogLevel,
  silentLogger,
} from "./job/logger.js";
export { LockHeldError } from "./locks/lock-file.js";
export { RigLockedError } from "./locks/rig-lock.js";
export { getOp, OPS } from "./ops/registry.js";
export { locateRevertRig, planRevert, type RevertPlan, revertOp } from "./ops/revert.js";
export { draftsInScope, reviewOp, reviewScope } from "./ops/review.js";
export {
  type AgentOpDefinition,
  type DeterministicOpDefinition,
  NO_TOOL_CAPABILITIES,
  type OpCapabilities,
  type OpContext,
  type OpDefinition,
  type OpProblem,
  type OpRepoCheck,
  type StagedTask,
  type StagingResult,
  type TaskOutput,
  type TaskPlan,
  validateWrites,
} from "./ops/types.js";
export {
  AGENT_DEFAULT_MODEL,
  DEFAULT_CONCURRENCY,
  DEFAULT_TASK_BUDGET_USD,
  type ExitCode,
  type JobOptions,
  MAX_AGENT_ATTEMPTS,
  MAX_CONCURRENCY,
  PipelineError,
  type RunnerEnv,
} from "./pipeline/context.js";
export { type DryRunResult, type DryRunTask, dryRunJob } from "./pipeline/dry-run.js";
export { generatedFor } from "./pipeline/generated.js";
export { type JobResult, type JobStatus, runJob } from "./pipeline/job.js";
export type { TaskResult, TaskStatus, TaskStop } from "./pipeline/task.js";
export { buildSandboxProfile, type SourceProblem } from "./profile/build-profile.js";
export { loadSkill, SKILLS_DIR } from "./skills/load.js";
export {
  hashSourceText,
  htmlToText,
  normalizeSourceText,
  SOURCE_NORMALIZATION_VERSION,
} from "./sources/normalize.js";
export { observeReads } from "./sources/observe.js";
export {
  createSourceReaders,
  type SourceReaderSetup,
  type TaskSourceReaders,
} from "./sources/readers.js";
export { recordSources, type SourceReaders } from "./sources/record.js";
export {
  type ObservedRead,
  type ProposedSourceRecord,
  proposedSourceRecordSchema,
  type ReadResult,
} from "./sources/types.js";
