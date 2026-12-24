import type { SiteRequest } from "@learn-rig/contract";
import {
  CURRICULUM_FILE,
  type Diagnostic,
  error,
  RESEARCH_FILE,
  RIG_MANIFEST_FILE,
  type Rig,
  ROOT_FIELD,
  type SourcePolicy,
} from "@learn-rig/contract";
import type { z } from "zod";
import type { AgentInfo } from "../agent/types.js";
import type { Repo } from "../git/repo.js";
import type { IdAssignment, IdReservations } from "../ids/reserve.js";
import type { JobLogDraft } from "../job/log.js";
import type { Logger } from "../job/logger.js";
import type { OpenedPage } from "../research/check-proposed.js";
import type { ProvidedPages } from "../sources/planned.js";
import type { WebPageRead } from "../sources/read-web.js";
import type { TaskSourceReaders } from "../sources/readers.js";
import type { SourceReaders } from "../sources/record.js";
import type { ObservedRead, ProposedSourceRecord } from "../sources/types.js";

/**
 * An op (plan §4 "Op"): a named, versioned operation on a rig. The pipeline runs every op the
 * same way; an op only plans its tasks, stages and collects agent work (or applies a
 * deterministic change), and may add gates. Agent-neutral: capabilities, never tool names.
 */

/**
 * What an agent op may do, in the vocabulary of FEAT-003 D1. There is deliberately no field for
 * running code: no op can ask for it.
 */
export interface OpCapabilities {
  readonly files: { readonly read: boolean; readonly write: boolean };
  /** Use the rig's source policy (registered local folders, MCP servers, web domains). */
  readonly sources: boolean;
  /** Web search; granted only when the rig's policy also allows it. */
  readonly webSearch: boolean;
  /**
   * Read any public page and search the web (FEAT-023). `sources` must then be false, and the
   * op's name must be in `OPEN_WEB_OPS`. Never stage text from the learner's notes with it.
   */
  readonly openWeb: boolean;
}

/** The no-tools capabilities (`grade`, `quiz`). */
export const NO_TOOL_CAPABILITIES: OpCapabilities = {
  files: { read: false, write: false },
  sources: false,
  webSearch: false,
  openWeb: false,
};

/** One unit of work: at most one commit. No two tasks of a job share a node. */
export interface TaskPlan {
  /** Runner-supplied web text for staging, shared across attempts. */
  readonly providedPages?: ProvidedPages;
  /** Content id, unique in the job. */
  readonly id: string;
  /** The `Rig-Scope` trailer, e.g. `node:<id>/L0` (≤ 256 characters). */
  readonly scope: string;
  /** Node folders the task may write. */
  readonly nodes: readonly string[];
  /** Op-specific data the planner hands to `stage` / `apply`. */
  readonly data?: unknown;
}

/** What a task produced, before ids are assigned and sources recorded. */
export interface TaskOutput {
  readonly siteRequests?: readonly SiteRequest[];
  readonly requestDepths?: readonly string[];
  /** Rig-relative path → new UTF-8 content, or null to delete the file. */
  readonly writes: Readonly<Record<string, string | null>>;
  /** Node id → the sources the agent says it used for that node. */
  readonly proposedSources?: Readonly<Record<string, readonly ProposedSourceRecord[]>>;
  /** Node id to source records that need a read before they can be cited again. */
  readonly staleSources?: Readonly<Record<string, readonly string[]>>;
  /**
   * What the agent proposed, for the op's own check (`verify`), which turns it into writes. It is
   * never written itself.
   */
  readonly proposed?: unknown;
  /** Id changes from reconciling an explicitly scoped practice pool. */
  readonly practiceIds?: {
    readonly kept: readonly string[];
    readonly retired: readonly string[];
    readonly added: readonly IdAssignment[];
  };
  /** The commit subject. */
  readonly message: string;
  /** `Rig-Reverts` for the revert op's commit. */
  readonly reverts?: string;
  /**
   * Lines for the user (the Designer's suggested domains and questions, FEAT-005). They reach
   * `JobResult.tasks[].notes` and the CLI output, never the job log.
   */
  readonly notes?: readonly string[];
  /**
   * Problems the op found while collecting the agent's work (an edit the op's mode does not
   * allow). Errors fail the attempt like gate errors, and go back to the agent with the retry.
   */
  readonly diagnostics?: readonly Diagnostic[];
}

/** Everything an op sees about the job it runs in. */
export interface OpContext<Args = unknown> {
  readonly args: Args;
  readonly jobId: string;
  readonly rigDir: string;
  readonly repo: Repo;
  /** HEAD commit, or null on an unborn branch. */
  readonly headCommit: string | null;
  /** The rig at HEAD; undefined when it is not committed yet. */
  readonly head: Rig | undefined;
  /** Reads a rig-relative file as committed at HEAD (undefined when absent). */
  readonly readHead: (path: string) => Promise<string | undefined>;
  /** The detected agent (agent ops only). */
  readonly agent?: AgentInfo;
  /** The model requested (the model flag, else the rig's `ops.<op>.model`); undefined = the agent's default. */
  readonly model?: string;
  readonly jobsDir: string;
  readonly now: () => Date;
  /** A new rig uuid (the injected generator, or `randomUUID`). */
  readonly newUuid: () => string;
  readonly logger: Logger;
  readonly signal?: AbortSignal | undefined;
  /** Opens readers with the committed source policy. The caller closes the readers. */
  readonly openSourceReaders: () => TaskSourceReaders;
  /**
   * Opens a public page with learn-rig's own reader. `blocked` sites are never contacted; with
   * `domains`, only those sites are read.
   */
  readonly openPage: (
    url: string,
    options: { readonly blocked: readonly string[]; readonly domains?: readonly string[] },
  ) => Promise<WebPageRead>;
  readonly recordPlanningEvent: (
    event: Extract<JobLogDraft, { type: "source_checked" | "page_checked" | "refresh_plan" }>,
  ) => void;
}

/** The files and prompt of one staged agent task. */
/** A folder of the learner's own, by its source id. */
export interface LocalFolder {
  readonly id: string;
  readonly root: string;
}

export interface StagedTask {
  readonly requestDepths?: readonly string[];
  /** Staging-relative path → content, written into the agent's workspace. */
  readonly files: Readonly<Record<string, string>>;
  readonly prompt: string;
  /** On a retry: what this folder holds and what to do, instead of the general sentence. */
  readonly retryNote?: string;
  /** A task that cannot be staged fails before an agent runs. */
  readonly problem?: Diagnostic;
  /** Staging-relative file in which the agent writes its proposed source records (JSON). */
  readonly proposedSourcesFile?: string;
}

/** What `collect` sees after an agent run. */
export interface StagingResult {
  readonly dir: string;
  readonly reservations: IdReservations;
  readonly taskId: string;
  /** The run's structured output, when the op asked for one. */
  readonly output?: unknown;
  /** Reads a staging-relative file the agent wrote (undefined when absent). */
  readonly read: (path: string) => Promise<string | undefined>;
}

/** A reason an op may not run: exit 2 (usage) or exit 3 (precondition). */
export interface OpProblem {
  readonly exitCode: 2 | 3;
  readonly message: string;
}

/** What `checkRepo` sees. */
export interface OpRepoCheck<Args> {
  readonly args: Args;
  readonly repo: Repo;
  /** The rig at HEAD, when it loads. */
  readonly rig: Rig | undefined;
}

interface OpBase<Args> {
  /** Content id; also the CLI command name. */
  readonly name: string;
  /** Semver; goes into `Rig-Op-Version` and the job log. */
  readonly version: string;
  readonly argsSchema: z.ZodType<Args>;
  /**
   * The arguments `job_start` keeps (default: all of them). Leaves out what the learner wrote
   * about themselves.
   */
  logArgs?(args: Args): Record<string, unknown>;
  /**
   * False only for ops that make or fix a curriculum (`new`, `revise`, `approve`, `revert`), and
   * `bridge-add`, which changes only `rig.yaml` (FEAT-005 D7).
   */
  readonly requiresApproved: boolean;
  /** True when these arguments plan no agent task, so the job needs no agent. */
  readonly runsWithoutAgent?: (args: Args) => boolean;
  /** Refuse when the committed rig has errors (D9). Default true; `revert` turns it off. */
  readonly requiresValidHead?: boolean;
  /** Run the id-stability gate against HEAD (default true; `revert` turns it off, D10). */
  readonly idStability?: boolean;
  /**
   * The op creates the rig (`new`, FEAT-005): a repository with no commits, or no rig at HEAD,
   * is expected rather than a problem, and the job reports the new rig's uuid.
   */
  readonly createsRig?: boolean;
  /** The task budget when neither the flag nor the rig's `ops.<op>` sets one (FEAT-005 D8). */
  readonly defaultBudgetUsd?: number;
  /** May write `README.md`, `LICENSE` and `.gitignore` at the rig root (`new` only). */
  readonly writesRootFiles?: boolean;
  /** May write `research.yaml`: only an op with a single task (`new`, `revert`), so tasks never conflict. */
  readonly writesResearchFile?: boolean;
  /** May write any node folder (ops that create nodes). */
  readonly writesAnyNode?: boolean;
  /**
   * The writes go into the rig byte for byte: no id assignment and no BOM or line-ending
   * normalization. `revert` restores committed content exactly.
   */
  readonly exactWrites?: boolean;
  /** Keep the bytes of existing documents when an op supplies its own text edits. */
  readonly preserveWriteText?: boolean;
  /**
   * The result may have no `rig.yaml` at all (reverting the job that created the rig); the
   * gates are then skipped.
   */
  readonly mayRemoveRig?: boolean;
  /**
   * Checks the args against the repository's history (async), after the other preflight
   * checks found a repository. Each problem carries its exit code (2 usage, 3 refused).
   */
  checkRepo?(input: OpRepoCheck<Args>): Promise<readonly OpProblem[]>;
  /**
   * Checks the args against the committed rig (an unknown track or node, …). Each message is a
   * usage problem (exit 2), reported by preflight with the others.
   */
  checkArgs?(args: Args, rig: Rig | undefined): readonly string[];
  planTasks(ctx: OpContext<Args>): Promise<readonly TaskPlan[]>;
  /**
   * Called under the repository lock, before the gates run again, when `HEAD` moved since the job
   * started: turns the task's writes into ones that keep what other tasks saved in the same
   * files. `read` reads the commit that is `HEAD` now. An error fails the task with its message
   * and leaves the rig alone. Without it, a task's writes replace the files.
   */
  rebaseWrites?(
    ctx: OpContext<Args>,
    task: TaskPlan,
    writes: Readonly<Record<string, string | null>>,
    read: (path: string) => Promise<string | undefined>,
  ): Promise<Readonly<Record<string, string | null>>>;
  /** Extra, op-specific gates on the result. Pure. */
  gates?(ctx: OpContext<Args>, task: TaskPlan, rig: Rig): readonly Diagnostic[];
  /** Summary shown before running the plan and in dry runs. */
  describePlan?(
    ctx: OpContext<Args>,
    tasks: readonly TaskPlan[],
    budgetUsd: number,
  ): readonly string[];
  /** Structured details produced while planning, also included in JSON results. */
  planReport?(ctx: OpContext<Args>): unknown;
  /** Lines a dry run prints about what the op would do (deterministic ops). */
  describeDryRun?(ctx: OpContext<Args>, tasks: readonly TaskPlan[]): Promise<readonly string[]>;
}

/** What the op's own check of an attempt sees. */
export interface VerifyInput {
  /** The collected output, with its final ids. */
  readonly output: TaskOutput;
  /** The ids the runner gave to what the agent named, so a check can follow the agent's ids. */
  readonly assignments: readonly IdAssignment[];
  readonly attempt: number;
  /** What the last `verify` of this task returned as `progress`. */
  readonly progress?: unknown;
  /** The reads the agent made in this task, over all its attempts. */
  readonly observed: readonly ObservedRead[];
  /** The addresses the agent opened with the page tool in this task, over all its attempts. */
  readonly opened: readonly OpenedPage[];
  readonly avoid: readonly string[];
  /** Opens a public page, once per address and task. Never contacts an avoided site. */
  readonly openPage: (url: string) => Promise<WebPageRead>;
  /** Reads the run's own local and MCP sources. */
  readonly readers: SourceReaders;
  readonly log: (event: Extract<JobLogDraft, { type: "page_checked" }>) => void;
}

export interface VerifyResult {
  /** The output to save. */
  readonly output: TaskOutput;
  /**
   * Topic folders the check itself moves or deletes, besides the task's own. The agent's output
   * was already checked against the task, so this never lets the agent write there.
   */
  readonly folders?: readonly string[];
  /** Problems that fail the attempt, like gate errors. */
  readonly diagnostics?: readonly Diagnostic[];
  /**
   * Problems worth another attempt, but not worth losing the output for: without attempts or
   * budget left they become warnings and the output is saved.
   */
  readonly soft?: readonly Diagnostic[];
  /** Handed to the next attempt's `stage` and `verify`: what passed and need not be redone. */
  readonly progress?: unknown;
  /** The task's error when no attempt left anything to save. */
  readonly empty?: { readonly code: string; readonly message: string };
}

export interface AgentOpDefinition<Args = unknown> extends OpBase<Args> {
  readonly mode: "agent";
  /** The most this op may use; `capabilitiesFor` chooses per run. Read it with `capabilitiesOf`. */
  readonly capabilities: OpCapabilities;
  capabilitiesFor?(ctx: Pick<OpContext<Args>, "args" | "head">): OpCapabilities;
  /** Narrows the course's source policy for this run. Read it with `effectivePolicy`. */
  policyFor?(ctx: Pick<OpContext<Args>, "args" | "head">, policy: SourcePolicy): SourcePolicy;
  /** Sites the run never contacts (default: the course's `research.avoid`). */
  avoidedSites?(ctx: Pick<OpContext<Args>, "args" | "head">): readonly string[];
  /**
   * Checks an attempt's output beyond the pure gates; the only place that opens the pages an
   * agent proposed. Runs after ids are assigned, before the gates.
   */
  verify?(ctx: OpContext<Args>, task: TaskPlan, input: VerifyInput): Promise<VerifyResult>;
  /**
   * Also collect and verify what a run left behind when it ended early (a budget, a time or a
   * usage limit, an agent error), and save what passed. Never after the user's own stop.
   */
  readonly savesPartialWork?: boolean;
  /** Folder name under `packages/runner/skills/`. */
  readonly skill: string;
  /** Keep source text and generated prose out of per-step job log events, always or per run. */
  readonly redactAgentContent?: boolean | ((args: Args) => boolean);
  /** Structured output the agent must return (exported with `z.toJSONSchema()`). */
  readonly outputSchema?: z.ZodType;
  outputSchemaFor?(args: Args): z.ZodType | undefined;
  /**
   * The source policy when there is no rig at HEAD (`new`, from the interview). An agent op
   * without it needs a committed rig.
   */
  sourcePolicy?(ctx: Pick<OpContext<Args>, "args">): SourcePolicy;
  /**
   * `progress` is what the last `verify` of this task returned, on a retry. `folders` are the
   * local sources this run may read: always none for a run with open web access.
   */
  stage(
    ctx: OpContext<Args>,
    task: TaskPlan,
    progress?: unknown,
    folders?: readonly LocalFolder[],
  ): Promise<StagedTask>;
  collect(ctx: OpContext<Args>, task: TaskPlan, staging: StagingResult): Promise<TaskOutput>;
  /** The problems as the agent reads them on a retry, for a run that must not see course ids. */
  agentDiagnostics?(
    ctx: OpContext<Args>,
    task: TaskPlan,
    diagnostics: readonly Diagnostic[],
  ): readonly Diagnostic[];
}

export interface DeterministicOpDefinition<Args = unknown> extends OpBase<Args> {
  readonly mode: "deterministic";
  apply(ctx: OpContext<Args>, task: TaskPlan): Promise<TaskOutput>;
}

export type OpDefinition<Args = unknown> =
  | AgentOpDefinition<Args>
  | DeterministicOpDefinition<Args>;

const ROOT_FILES = new Set(["README.md", "LICENSE", ".gitignore"]);

function badPath(path: string): string | undefined {
  if (path === "" || path.includes("\0")) {
    return "an empty path";
  }
  if (path.includes("\\")) {
    return "a path with a backslash";
  }
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) {
    return "an absolute path";
  }
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    return "a path with `.`, `..` or an empty segment";
  }
  if (parts.includes(".git")) {
    return "a path inside `.git`";
  }
  return undefined;
}

/**
 * Checks a task's writes against what it may touch: `rig.yaml`, `curriculum.yaml`,
 * `nodes/<node>/**` for the task's own nodes, `proposals/*.md`, and (for `new`) the root
 * `README.md`, `LICENSE` and `.gitignore`. Problems are diagnostics, so the retry loop can feed
 * them back to the agent.
 */
export function validateWrites(
  writes: Readonly<Record<string, string | null>>,
  task: TaskPlan,
  op: Pick<OpBase<unknown>, "writesRootFiles" | "writesAnyNode" | "writesResearchFile">,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const nodes = new Set(task.nodes);
  for (const [path, content] of Object.entries(writes)) {
    const bad = badPath(path);
    if (bad !== undefined) {
      out.push(
        error(
          "write.path.invalid",
          path,
          ROOT_FIELD,
          `the task wrote ${bad}; write rig-relative paths only`,
        ),
      );
      continue;
    }
    if (content !== null && typeof content !== "string") {
      out.push(error("write.content.invalid", path, ROOT_FIELD, "file content must be text"));
      continue;
    }
    const parts = path.split("/");
    const allowed =
      path === RIG_MANIFEST_FILE ||
      path === CURRICULUM_FILE ||
      (op.writesResearchFile === true && path === RESEARCH_FILE) ||
      (parts[0] === "proposals" && parts.length === 2 && path.endsWith(".md")) ||
      (op.writesRootFiles === true && ROOT_FILES.has(path)) ||
      (parts[0] === "nodes" &&
        parts.length >= 3 &&
        (op.writesAnyNode === true || nodes.has(parts[1] ?? "")));
    if (!allowed) {
      out.push(
        error(
          "write.outside-scope",
          path,
          ROOT_FIELD,
          parts[0] === "nodes"
            ? `this task may only write the node folders ${[...nodes].map((n) => `nodes/${n}/`).join(", ") || "(none)"}`
            : "this task may not write this file",
        ),
      );
    }
  }
  return out;
}
