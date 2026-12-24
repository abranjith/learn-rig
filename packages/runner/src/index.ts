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
export { planAuthor } from "./author/plan.js";
export * from "./build/run.js";
export {
  designerCurriculumGates,
  designerGates,
  designerManifestGates,
} from "./designer/gates.js";
export { type DesignerNotes, designerNotesSchema, parseDesignerNotes } from "./designer/notes.js";
export { agreedNames, openWebProblems } from "./designer/open-web.js";
export {
  bridgeFromCompare,
  citationModeFor,
  contractRangeFor,
  type FieldEdit,
  imposeOwnedFields,
  normalizeProposedCurriculum,
  type OwnedFields,
  ownedFieldsForNew,
  ownedFieldsFromHead,
  PLANNED_SINCE,
} from "./designer/owned-fields.js";
export { designerReference } from "./designer/reference.js";
export {
  effectiveHistory,
  findJobCommits,
  findRevertOf,
  laterChanges,
  parentOf,
  type RigCommit,
  readBlob,
  rigHistory,
  touchedPaths,
} from "./git/history.js";
export {
  GIT_INIT_VERSION,
  type InitRigOptions,
  type InitRigResult,
  initRigRepository,
  isRigFile,
  previewRigFiles,
  strayFilesMessage,
} from "./git/init.js";
// FEAT-004: the op pipeline and the parts every op reuses.
export {
  commitTask,
  GitCommitError,
  inspectRepo,
  MIN_GIT_VERSION,
  notInRepoMessage,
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
export {
  type CalibrationCaseInput,
  type CalibrationCaseResult,
  type CalibrationDimensionResult,
  type CalibrationDimensionSummary,
  type CalibrationDryRun,
  type CalibrationInput,
  type CalibrationReport,
  type CalibrationResult,
  calibrationReport,
  dryRunCalibration,
  runCalibration,
} from "./grade/calibrate.js";
export { escapeAnswer, type GradePromptInput, gradePrompt } from "./grade/prompt.js";
export {
  checkGradeOutput,
  dryRunGrade,
  GRADE_TASK_ID,
  type GradeDryRun,
  type GradeJobInput,
  type GradeJobResult,
  type GradePlan,
  gradePreflight,
  gradeTask,
  openGradeLog,
  runGradeJob,
} from "./grade/run.js";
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
export { type JobProblem, writeJobProblem } from "./job/problem.js";
export { LockHeldError } from "./locks/lock-file.js";
export { RigLockedError } from "./locks/rig-lock.js";
export {
  cleanupRigFolder,
  describeFolderPlan,
  type GitConsent,
  noConsentMessage,
  type PreparedRigFolder,
  planRigFolder,
  prepareRigFolder,
  type RigFolderPlan,
} from "./new-rig/prepare.js";
export { avoidedSites, capabilitiesOf, effectivePolicy } from "./ops/access.js";
export {
  type ApprovalPlan,
  type ApproveReport,
  approveOp,
  approveStatus,
  planApproval,
  type UnreadablePage,
} from "./ops/approve.js";
export { assessOp } from "./ops/assess.js";
export { authorOp } from "./ops/author.js";
export {
  authoredLevels,
  type BridgePlan,
  bridgeAddOp,
  describePhases,
  planBridge,
} from "./ops/bridge-add.js";
export { type GradeOpDefinition, gradeOp } from "./ops/grade.js";
export { appendToTopLevelList } from "./ops/manifest-edit.js";
export {
  INTERVIEW_FILE,
  interviewFor,
  manifestSkeleton,
  NOTES_FILE,
  newLogArgs,
  newOp,
} from "./ops/new.js";
export { type PlanEditReport, planEditOp, setContractRange } from "./ops/plan-edit.js";
export { quizOp } from "./ops/quiz.js";
export { refreshOp } from "./ops/refresh.js";
export { getOp, OPS } from "./ops/registry.js";
export {
  RESEARCH_BUDGET_USD,
  researchOp,
} from "./ops/research.js";
export {
  earlierBuildToUndo,
  locateRevertRig,
  planRevert,
  type RevertPlan,
  revertOp,
} from "./ops/revert.js";
export { draftsInScope, reviewOp, reviewScope } from "./ops/review.js";
export {
  CHANGE_SET_FILE,
  changeSetGates,
  NOTE_FILE,
  PENDING_FILE,
  type ReviseMode,
  type ReviseReport,
  reviseOp,
  withPendingChangeSet,
} from "./ops/revise.js";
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
  type VerifyInput,
  type VerifyResult,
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
export {
  type ParentJobInput,
  type ParentJobResult,
  parentLockPath,
  type RunChild,
  runParentJob,
} from "./pipeline/parent-job.js";
export { createSpendingLimit, type SpendingLimit } from "./pipeline/spending.js";
export type { TaskResult, TaskStatus, TaskStop } from "./pipeline/task.js";
export { type OpenPageResult, openPages, type PageToOpen } from "./plan/open-pages.js";
export {
  buildSandboxProfile,
  missingSourceMessage,
  type SourceProblem,
} from "./profile/build-profile.js";
export { checkSources, type SourceCheck } from "./refresh/check.js";
export { checkRefreshScope, citedRecords } from "./refresh/cited.js";
export { planRefresh } from "./refresh/plan.js";
export {
  describeRefresh,
  type RefreshPreviewReport,
  type RefreshReport,
  refreshPreview,
  refreshReport,
  rewriteLines,
} from "./refresh/report.js";
export {
  type CheckedPage,
  type CheckedPages,
  type CheckProposedInput,
  checkProposedPages,
  type OpenedPage,
  type ProposedPage,
  plainLine,
  type RefusedPage,
} from "./research/check-proposed.js";
export { hasOwnSources } from "./research/notes.js";
export { researchRangeProblem, topicsToResearch } from "./research/target.js";
export { loadSkill, SKILLS_DIR } from "./skills/load.js";
export {
  checkStartPages,
  START_PAGES_FILE,
  type StartPageCheck,
  type StartPageCheckOptions,
  startPagesFiles,
} from "./sources/check-pages.js";
export {
  hashSourceText,
  htmlToText,
  normalizeSourceText,
  SOURCE_NORMALIZATION_VERSION,
} from "./sources/normalize.js";
export { observeReads } from "./sources/observe.js";
export {
  PAGE_TOOL_MAX_CHARS,
  PAGE_TOOL_NAME,
  PAGE_TOOL_SERVER_ID,
  type PageToolEndpoint,
  type PageToolHandle,
  type PageToolOptions,
  startPageTool,
} from "./sources/page-tool.js";
export { createPublicFetch, type PublicFetchOptions } from "./sources/public-fetch.js";
export {
  ANY_PUBLIC_HOST,
  openWebPage,
  type PageHop,
  readWebSource,
  type WebPageRead,
  type WebReaderOptions,
} from "./sources/read-web.js";
export {
  createSourceReaders,
  type SourceReaderSetup,
  type TaskSourceReaders,
} from "./sources/readers.js";
export { recordSources, type SourceReaders } from "./sources/record.js";
export { setPlannedSources, withPlannedIds } from "./sources/sources-file.js";
export {
  type ObservedRead,
  type ProposedSourceRecord,
  proposedSourceRecordSchema,
  type ReadProblem,
  type ReadProblemCode,
  type ReadResult,
} from "./sources/types.js";
