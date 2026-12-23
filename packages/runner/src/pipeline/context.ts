import type { JobLogEvent } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import type { AgentAdapter } from "../agent/adapter.js";
import type { AgentPlatform } from "../agent/types.js";
import type { GitEnv } from "../git/run.js";
import type { Logger } from "../job/logger.js";
import type { PageToolHandle, PageToolOptions } from "../sources/page-tool.js";
import type { WebPageRead, WebReaderOptions } from "../sources/read-web.js";
import type { SourceReaderSetup, TaskSourceReaders } from "../sources/readers.js";
import type { SpendingLimit } from "./spending.js";

/** A task's budget when neither the budget flag nor the rig's `ops.<op>` sets one (D7). */
export const DEFAULT_TASK_BUDGET_USD = 1;
/** Parallel tasks when neither the concurrency flag nor the rig's `ops.<op>` sets it (D7). */
export const DEFAULT_CONCURRENCY = 2;
export const MAX_CONCURRENCY = 8;
/** Attempts per agent task: the first and two retries (plan §7). */
export const MAX_AGENT_ATTEMPTS = 3;
/** A task with less budget left than this does not start another attempt (D7). */
export const MIN_ATTEMPT_BUDGET_USD = 0.01;
/** `Rig-Model` when no model was asked for: the agent chose (FEAT-003 reports none). */
export const AGENT_DEFAULT_MODEL = "agent-default";

/**
 * Everything the pipeline needs from outside (injected, so tests run without a real agent,
 * network or home). The runner never reads `config.json`: the CLI passes the registry (D2).
 */
export interface RunnerEnv {
  /** Required for agent ops. */
  readonly adapter?: AgentAdapter;
  readonly registry: SourceRegistry;
  readonly jobsDir: string;
  readonly locksDir: string;
  /** Parent of staging folders; must be outside any git repository. */
  readonly tmpDir: string;
  readonly logger: Logger;
  readonly clock: () => Date;
  readonly newJobId: () => string;
  /** A new rig uuid (`new`, FEAT-005); default `randomUUID`. Tests inject a fixed one. */
  readonly newUuid?: () => string;
  readonly platform: AgentPlatform;
  /** Opens the source readers for one task (default: `createSourceReaders`). */
  readonly readers: (
    setup: Pick<SourceReaderSetup, "registry" | "policy" | "blocked" | "signal">,
  ) => TaskSourceReaders;
  /** Starts the page tool for one attempt of an open-web op (default: `startPageTool`). */
  readonly pageTool: (
    setup: Pick<PageToolOptions, "signal" | "onPage" | "blocked">,
  ) => Promise<PageToolHandle>;
  /**
   * Opens a public page, to check one an agent proposed or the learner planned (default:
   * `openWebPage`, on `ANY_PUBLIC_HOST` unless `domains` names sites).
   */
  readonly openPage: (
    url: string,
    options: Pick<WebReaderOptions, "blocked" | "signal"> &
      Partial<Pick<WebReaderOptions, "domains">>,
  ) => Promise<WebPageRead>;
  /** Stops the job: running agents are aborted, queued tasks cancelled. */
  readonly signal?: AbortSignal;
  /** Extra environment for git (tests isolate the user's git config). */
  readonly gitEnv?: GitEnv;
  /** Keep staging folders (`RIG_KEEP_STAGING=1`); their paths go to the logger. */
  readonly keepStaging?: boolean;
  /** Where op skills live (tests); default: the package's `skills/`. */
  readonly skillsDir?: string;
  /** Per-attempt agent timeout. */
  readonly agentTimeoutMs?: number;
  /** Called with every job log event after it is written (the CLI's progress feed). */
  readonly onEvent?: (event: JobLogEvent) => void;
  /** Human-readable plan details, emitted before the first task starts. */
  readonly onPlan?: (lines: readonly string[]) => void;
}

/** What the caller chose for this job (flags); each falls back to the rig's `ops.<op>`. */
export interface JobOptions {
  /** A job id chosen by the caller (the server, or the hidden job-id flag); a ULID. */
  readonly jobId?: string;
  readonly origin?: "cli" | "shell";
  /** The job this one belongs to (`runParentJob`); written to `job_start`. */
  readonly parent?: string;
  /** The commits also name `parent`, so they can be undone together. */
  readonly undoWithParent?: boolean;
  /** A limit this job shares with others; each task reserves its budget before it starts. */
  readonly spending?: SpendingLimit;
  readonly exceptNodes?: readonly string[];
  readonly stopAfterFailures?: { limit: number; already: number };
  readonly model?: string;
  readonly concurrency?: number;
  readonly maxBudgetUsd?: number;
  /**
   * The user's git consent (FEAT-005 D3), for the dry run of an op that creates a rig whose
   * folder is not ready yet: it describes whether `git init` would run. Default `no`.
   */
  readonly gitConsent?: "yes" | "no" | "ask";
}

export type ExitCode = 0 | 1 | 2 | 3;

/** A problem that stops a job before any task runs; exit 2 (usage, bad rig) or 3 (precondition). */
export interface PipelineProblem {
  readonly exitCode: 2 | 3;
  readonly message: string;
  readonly code?: string;
}

/** Stops a job before it starts. Every problem found is reported together. */
export class PipelineError extends Error {
  override readonly name = "PipelineError";
  readonly exitCode: 1 | 2 | 3;
  readonly problems: readonly string[];
  readonly code?: string;
  constructor(exitCode: 1 | 2 | 3, problems: readonly string[], code?: string) {
    super(problems.join("\n"));
    this.exitCode = exitCode;
    this.problems = problems;
    if (code) this.code = code;
  }

  /** Exit 2 when any problem is a usage or rig error, else 3. */
  static from(problems: readonly PipelineProblem[]): PipelineError {
    const code = problems.some((problem) => problem.exitCode === 2) ? 2 : 3;
    const [first] = problems;
    return new PipelineError(
      code,
      problems.map((problem) => problem.message),
      problems.every((problem) => problem.code === first?.code) ? first?.code : undefined,
    );
  }
}
