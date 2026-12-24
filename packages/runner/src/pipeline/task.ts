import { mkdir, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  countDiagnostics,
  type Diagnostic,
  error,
  FIELD_SINCE,
  JOB_LOG_MAX_DIAGNOSTICS,
  loadRig,
  NODES_DIR,
  type Rig,
  type RigReader,
  ROOT_FIELD,
  rangeExcludesBefore,
  type SiteRequest,
  type SourcePolicy,
  type SourceRecord,
} from "@learn-rig/contract";
import { z } from "zod";
import { AGENT_ERROR_POLICY } from "../agent/adapter.js";
import type { AgentErrorCode, AgentRunSpec, AgentSandboxProfile } from "../agent/types.js";
import { replaceRequests, siteRequests } from "../author/site-requests.js";
import {
  commitTask,
  type Repo,
  type RepoHead,
  readHead,
  repoPath,
  restorePaths,
  statusPaths,
} from "../git/repo.js";
import { createGitRefReader } from "../git/rig-at-ref.js";
import type { Trailers } from "../git/trailers.js";
import { type AssignResult, assignIds } from "../ids/assign.js";
import type { IdReservations } from "../ids/reserve.js";
import type { JobLog, JobLogDraft } from "../job/log.js";
import type { LockInfo } from "../locks/lock-file.js";
import { withRepoLock } from "../locks/repo-lock.js";
import { avoidedSites, capabilitiesOf, effectivePolicy, localFolders } from "../ops/access.js";
import {
  type AgentOpDefinition,
  type OpContext,
  type OpDefinition,
  type TaskOutput,
  type TaskPlan,
  type VerifyResult,
  validateWrites,
} from "../ops/types.js";
import { buildSandboxProfile, sandboxPolicy } from "../profile/build-profile.js";
import type { OpenedPage } from "../research/check-proposed.js";
import { startPagesFiles } from "../sources/check-pages.js";
import { observeReads } from "../sources/observe.js";
import {
  PAGE_TOOL_MAX_URL_CHARS,
  type PageToolEndpoint,
  type PageToolHandle,
  pageText,
} from "../sources/page-tool.js";
import { loadProvidedPages, type ProvidedPages } from "../sources/planned.js";
import type { WebPageRead } from "../sources/read-web.js";
import { recordSources } from "../sources/record.js";
import { mergeSourceRecords } from "../sources/sources-file.js";
import {
  type ObservedRead,
  type ProposedSourceRecord,
  proposedSourceRecordSchema,
} from "../sources/types.js";
import { type AgentAttemptResult, runAgentAttempt } from "./agent-attempt.js";
import {
  AGENT_DEFAULT_MODEL,
  MAX_AGENT_ATTEMPTS,
  MIN_ATTEMPT_BUDGET_USD,
  type RunnerEnv,
} from "./context.js";
import { runGates } from "./gates.js";
import { createOverlayReader } from "./overlay-reader.js";
import { readStagedFile, withStaging, writeStagedFiles } from "./staging.js";

/** What every task of a job shares. */
export interface JobRun<Args> {
  readonly undoParent?: string;
  readonly op: OpDefinition<Args>;
  readonly ctx: OpContext<Args>;
  readonly env: RunnerEnv;
  readonly repo: Repo;
  readonly head: RepoHead;
  /** The rig at HEAD when the job started. */
  readonly rig: Rig | undefined;
  readonly headReader: RigReader | undefined;
  readonly log: JobLog;
  readonly reservations: IdReservations;
  /** Budget per task, shared by its attempts (D7). */
  readonly budgetUsd: number;
  /** The op's skill text (agent ops). */
  readonly instructions?: string;
  readonly lockInfo: Pick<LockInfo, "jobId" | "op" | "startedAt">;
  /** Aborts when the user stops the job or another task stops it. */
  readonly signal: AbortSignal;
}

/** Why a task stops the whole job (TASK-010): usage limits, isolation, preconditions. */
export interface TaskStop {
  readonly code: string;
  readonly message: string;
  readonly exitCode: 1 | 2 | 3;
  readonly resetsAt?: string;
}

export type TaskStatus = "succeeded" | "failed" | "cancelled" | "skipped";

export interface TaskResult {
  readonly siteRequests?: readonly SiteRequest[];
  readonly id: string;
  readonly scope: string;
  readonly status: TaskStatus;
  readonly attempts: number;
  readonly commit?: string;
  readonly error?: { readonly code: string; readonly message: string };
  readonly costUsd: number;
  readonly stop?: TaskStop;
  /** The task output's notes for the user (FEAT-005), when it produced any. */
  readonly notes?: readonly string[];
}

/** What the next attempt is told about the last one. */
export interface Feedback {
  readonly diagnostics: readonly Diagnostic[];
  /** Some of the work passed and was kept, so the next attempt only gets the rest. */
  readonly continuing?: boolean;
  /** The op's own sentence on what the folder holds now. */
  readonly note?: string;
  readonly agentError?: { readonly code: string; readonly message: string };
}

/** Why the job was stopped, when an agent's usage limit did it: what passed is still saved. */
export class UsageLimitStop extends Error {
  override readonly name = "UsageLimitStop";
}

/** True when a usage limit, and not the user, stopped the job. */
function stoppedByLimit(job: Pick<JobRun<never>, "signal" | "env">): boolean {
  return job.env.signal?.aborted !== true && job.signal.reason instanceof UsageLimitStop;
}

/** What a task remembers between its attempts, for the op's own check. */
interface TaskState {
  requests?: readonly SiteRequest[];
  provided?: Promise<ProvidedPages | undefined>;
  readonly observed: ObservedRead[];
  readonly opened: OpenedPage[];
  /** One read per address and task. */
  readonly pages: Map<string, Promise<WebPageRead>>;
  progress?: unknown;
}

/** What an attempt left in its staging folder. */
interface Collected {
  readonly output: TaskOutput;
  readonly observed: readonly ObservedRead[];
}

type AttemptOutcome =
  | ({ readonly kind: "output" } & Collected)
  | {
      readonly kind: "agent_error";
      readonly code: AgentErrorCode;
      readonly message: string;
      readonly resetsAt?: string;
      /** What the run finished before it failed (`savesPartialWork`). */
      readonly partial?: Collected;
    }
  | { readonly kind: "stage_error"; readonly problem: Diagnostic }
  | { readonly kind: "invalid"; readonly diagnostics: readonly Diagnostic[] }
  | { readonly kind: "stop"; readonly stop: TaskStop };

const SOURCES_FILE = /^nodes\/([^/]+)\/sources\.yaml$/;
const MAX_FEEDBACK = 50;

/** Agent failures after which finished work is still good. Never an isolation violation. */
const PARTIAL_CODES: ReadonlySet<AgentErrorCode> = new Set([
  "budget_exceeded",
  "max_turns",
  "timeout",
  "structured_output_missing",
  "protocol",
  "agent_failed",
  "usage_limited",
]);

/** The retry section appended to the prompt: the gate problems and the agent error, if any. */
export function feedbackSection(feedback: Feedback): string {
  const lines = [
    "",
    "",
    "## Problems found in your previous attempt",
    "",
    feedback.note !== undefined
      ? `The runner checked what you produced last time and found the problems below. ${feedback.note}`
      : feedback.continuing === true
        ? "The runner checked what you produced last time and kept what passed. This folder holds what is left of the task: only the topics listed here are left. The problems found were:"
        : "The runner checked what you produced last time and found the problems below. This folder holds a fresh copy of the task; do the task again and fix them.",
    "",
  ];
  if (feedback.agentError !== undefined) {
    lines.push(
      `- the run itself failed (${feedback.agentError.code}): ${feedback.agentError.message}`,
    );
  }
  for (const d of feedback.diagnostics.slice(0, MAX_FEEDBACK)) {
    const where = [d.file, d.field === ROOT_FIELD ? "" : d.field]
      .filter((part) => part !== "")
      .join(" ");
    lines.push(
      `- [${d.code}] ${where}${d.line === undefined ? "" : ` (line ${d.line})`}: ${d.message}`,
    );
  }
  if (feedback.diagnostics.length > MAX_FEEDBACK) {
    lines.push(`- … and ${feedback.diagnostics.length - MAX_FEEDBACK} more`);
  }
  return `${lines.join("\n")}\n`;
}

/** What the user is told when an agent error stops the whole job (TASK-010). */
export function stopMessage(code: string, message: string, resetsAt?: string): string {
  if (code === "usage_limited") {
    const when = resetsAt === undefined ? "" : ` It resets at ${resetsAt}.`;
    return `The agent's usage limit was reached.${when} Tasks already committed are kept; run the same command again to continue.`;
  }
  if (code === "isolation_violation") {
    return `The agent went outside its sandbox profile (${message}); the job was stopped. Tasks already committed are kept.`;
  }
  return message;
}

/** File content as the rig stores it: UTF-8 without a BOM, LF line endings. */
function toRigText(content: string): string {
  return content.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

/** Removes the folders of a deleted rig file that are now empty, up to the rig folder. */
async function removeEmptyFolders(rigDir: string, path: string): Promise<void> {
  const parts = path.split("/");
  for (let depth = parts.length - 1; depth > 0; depth -= 1) {
    try {
      await rmdir(join(rigDir, ...parts.slice(0, depth)));
    } catch {
      return;
    }
  }
}

async function writeIntoRig(
  rigDir: string,
  writes: Readonly<Record<string, string | null>>,
  exact: boolean,
): Promise<void> {
  // Deletions first, so a folder emptied by a move is gone before files are written elsewhere.
  const entries = Object.entries(writes).sort(
    ([, a], [, b]) => (a === null ? 0 : 1) - (b === null ? 0 : 1),
  );
  for (const [path, content] of entries) {
    const target = join(rigDir, ...path.split("/"));
    if (content === null) {
      await rm(target, { force: true });
      await removeEmptyFolders(rigDir, path);
    } else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, exact ? content : toRigText(content), "utf8");
    }
  }
}

function headRecords(rig: Rig | undefined, node: string): SourceRecord[] {
  return (rig?.content.get(node)?.sources ?? []).map(({ id, via, section, fetchedAt, hash }) => ({
    id,
    via,
    ...(section === undefined ? {} : { section }),
    fetchedAt,
    hash,
  }));
}

function writtenNodes(writes: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(writes)
    .map((path) => path.split("/"))
    .filter((parts) => parts[0] === NODES_DIR && parts.length >= 3)
    .map((parts) => parts[1] ?? "");
}

function subjectFor(op: { name: string }, task: TaskPlan, output: TaskOutput): string {
  const first = output.message.split(/\r?\n/)[0]?.trim() ?? "";
  const subject = `rig ${op.name}: ${first === "" ? task.scope : first}`;
  return subject.length > 200 ? `${subject.slice(0, 199)}…` : subject;
}

class TaskCommitError extends Error {
  override readonly name = "TaskCommitError";
}

/** The agent-neutral run spec for one attempt (also what a dry run describes). */
export function buildRunSpec<Args>(
  op: Pick<AgentOpDefinition<Args>, "name" | "version" | "outputSchema" | "outputSchemaFor">,
  ctx: Pick<OpContext<Args>, "model" | "args">,
  input: {
    readonly prompt: string;
    readonly instructions: string | undefined;
    readonly profile: AgentSandboxProfile;
    readonly budgetUsd: number;
    readonly feedback?: Feedback | undefined;
    readonly timeoutMs?: number | undefined;
    readonly pageTool?: PageToolEndpoint | undefined;
  },
): AgentRunSpec {
  const outputSchema = op.outputSchemaFor?.(ctx.args) ?? op.outputSchema;
  return {
    op: op.name,
    opVersion: op.version,
    prompt:
      input.feedback === undefined
        ? input.prompt
        : `${input.prompt}${feedbackSection(input.feedback)}`,
    ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
    profile: input.profile,
    ...(outputSchema === undefined
      ? {}
      : { outputSchema: z.toJSONSchema(outputSchema, { target: "draft-7" }) }),
    ...(ctx.model === undefined ? {} : { model: ctx.model }),
    maxBudgetUsd: input.budgetUsd,
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
    ...(input.pageTool === undefined ? {} : { pageTool: input.pageTool }),
  };
}

const MAX_HOST_CHARS = 253;
const MAX_PROBLEM_CHARS = 2000;

/**
 * The audit record of one page the agent asked for: every host that was contacted or refused.
 * Long values are cut, because an event over its limits would be dropped from the log.
 */
function webPageEvent(
  taskId: string,
  attempt: number,
  { url, read }: { readonly url: string; readonly read: WebPageRead },
): JobLogDraft {
  const shared = {
    type: "web_page" as const,
    taskId,
    attempt,
    url: url.slice(0, PAGE_TOOL_MAX_URL_CHARS),
    hops: read.hops.map(({ host, contacted }) => ({
      host: host.slice(0, MAX_HOST_CHARS),
      contacted,
    })),
  };
  return "problem" in read
    ? {
        ...shared,
        ok: false,
        problem: {
          code: read.problem.code,
          message: read.problem.message.slice(0, MAX_PROBLEM_CHARS),
        },
      }
    : {
        ...shared,
        ok: true,
        finalUrl: read.finalUrl.slice(0, PAGE_TOOL_MAX_URL_CHARS),
        mediaType: read.mediaType,
        chars: pageText(read.text).length,
      };
}

/** The source policy an agent op runs under; undefined for a deterministic op. */
function policyOf<Args>(job: JobRun<Args>): SourcePolicy | undefined {
  return job.op.mode === "agent" ? effectivePolicy(job.op, job.ctx) : undefined;
}

/** Runs the agent once in a fresh staging folder and collects what it produced. */
async function agentAttempt<Args>(
  job: JobRun<Args>,
  op: AgentOpDefinition<Args>,
  task: TaskPlan,
  attempt: number,
  budgetUsd: number,
  feedback: Feedback | undefined,
  state: TaskState,
): Promise<{ outcome: AttemptOutcome; costUsd: number }> {
  const { env, ctx, log } = job;
  const adapter = env.adapter;
  const policy = policyOf(job);
  const capabilities = capabilitiesOf(op, ctx);
  const denied = avoidedSites(op, ctx);
  if (adapter === undefined || policy === undefined) {
    return {
      outcome: {
        kind: "stop",
        stop: { code: "precondition", exitCode: 3, message: "no agent or rig for an agent op" },
      },
      costUsd: 0,
    };
  }
  return withStaging(
    {
      tmpDir: env.tmpDir,
      jobId: ctx.jobId,
      taskId: task.id,
      keep: env.keepStaging === true,
      logger: env.logger,
    },
    async (dir) => {
      state.requests = [];
      state.provided ??= loadProvidedPages(ctx, task, op.name);
      const providedPages = await state.provided;
      const staged = await op.stage(
        ctx,
        providedPages ? { ...task, providedPages } : task,
        state.progress,
        localFolders(op, ctx, env.registry),
      );
      if (staged.problem !== undefined) {
        return { outcome: { kind: "stage_error", problem: staged.problem }, costUsd: 0 };
      }
      // Source-enabled ops receive the rig’s starting pages as reading hints, if they may read any.
      const sandbox = sandboxPolicy(op, ctx.head, policy);
      const readsPages = capabilities.sources && sandbox.web.domains.length > 0;
      await writeStagedFiles(dir, {
        ...startPagesFiles(readsPages ? ctx.head?.manifest.startPages : undefined),
        ...staged.files,
      });
      const built = buildSandboxProfile(capabilities, sandbox, env.registry, dir, env.platform, {
        deniedDomains: denied,
      });
      if ("problems" in built) {
        return {
          outcome: {
            kind: "stop",
            stop: {
              code: "source_missing",
              exitCode: 3,
              message: built.problems.map((p) => p.message).join("\n"),
            },
          },
          costUsd: 0,
        };
      }
      const profile: AgentSandboxProfile = built.profile;
      const promptOnly =
        !capabilities.sources &&
        !capabilities.files.read &&
        !capabilities.files.write &&
        !capabilities.webSearch &&
        !capabilities.openWeb;
      const { redactAgentContent } = op;
      const redact =
        promptOnly ||
        (typeof redactAgentContent === "function"
          ? redactAgentContent(ctx.args)
          : redactAgentContent === true);
      let pageTool: PageToolHandle | undefined;
      if (profile.web.open) {
        try {
          pageTool = await env.pageTool({
            signal: job.signal,
            ...(denied.length === 0 ? {} : { blocked: denied }),
            onPage: (page) => {
              const { url, read } = page;
              state.opened.push({ url, ...("problem" in read ? {} : { finalUrl: read.finalUrl }) });
              log.write(webPageEvent(task.id, attempt, page));
            },
          });
        } catch (cause) {
          const code = job.signal.aborted ? "aborted" : "agent_failed";
          const message = `the page tool could not start: ${(cause as Error).message}`;
          return { outcome: { kind: "agent_error", code, message }, costUsd: 0 };
        }
      }
      let attemptResult: AgentAttemptResult;
      try {
        attemptResult = await runAgentAttempt({
          adapter,
          spec: buildRunSpec(op, ctx, {
            prompt: staged.prompt,
            instructions: job.instructions,
            profile,
            budgetUsd,
            feedback:
              feedback === undefined
                ? undefined
                : {
                    ...feedback,
                    diagnostics:
                      op.agentDiagnostics?.(ctx, task, feedback.diagnostics) ??
                      feedback.diagnostics,
                    ...(staged.retryNote === undefined ? {} : { note: staged.retryNote }),
                  },
            timeoutMs: env.agentTimeoutMs,
            pageTool: pageTool?.endpoint,
          }),
          log,
          taskId: task.id,
          attempt,
          redact,
          signal: job.signal,
        });
      } finally {
        await pageTool?.close();
      }
      const { costUsd } = attemptResult;
      const events = attemptResult.ok ? attemptResult.run.events : attemptResult.events;
      const structured = attemptResult.ok ? attemptResult.run.structuredOutput : undefined;
      const observed = observeReads(events, profile, env.platform, providedPages?.urls);
      state.observed.push(...observed.reads);
      const depth = staged.requestDepths?.[0];
      if (ctx.head && task.nodes[0] && depth) {
        const text = await readStagedFile(dir, "site-requests.json").catch(() => undefined);
        state.requests = siteRequests(ctx.head, task.nodes[0], depth, text, env.logger);
      }
      const collect = () =>
        op.collect(ctx, task, {
          dir,
          reservations: job.reservations,
          taskId: task.id,
          ...(structured === undefined ? {} : { output: structured.value }),
          read: (path) => readStagedFile(dir, path),
        });
      if (!attemptResult.ok) {
        const { code, message, resetsAt } = attemptResult;
        const mayKeep = PARTIAL_CODES.has(code) || (code === "aborted" && stoppedByLimit(job));
        let partial: Collected | undefined;
        if (op.savesPartialWork === true && mayKeep) {
          try {
            partial = { output: await collect(), observed: observed.reads };
          } catch (cause) {
            env.logger.debug(
              { taskId: task.id, reason: (cause as Error).message },
              "nothing usable was left behind by the failed run",
            );
          }
        }
        return {
          outcome: {
            kind: "agent_error",
            code,
            message,
            ...(resetsAt === undefined ? {} : { resetsAt }),
            ...(partial === undefined ? {} : { partial }),
          },
          costUsd,
        };
      }
      for (const ignored of observed.ignored) {
        env.logger.debug({ taskId: task.id, ...ignored }, "tool call is not a source read");
      }
      let output: TaskOutput;
      try {
        output = await collect();
        if (staged.requestDepths)
          output = { ...output, requestDepths: staged.requestDepths, siteRequests: state.requests };
      } catch (cause) {
        return {
          outcome: {
            kind: "invalid",
            diagnostics: [
              error(
                "output.invalid",
                ".",
                ROOT_FIELD,
                `the output could not be used: ${(cause as Error).message}`,
              ),
            ],
          },
          costUsd,
        };
      }
      return { outcome: { kind: "output", output, observed: observed.reads }, costUsd };
    },
  );
}

interface CheckedOutput {
  /** The output as the op's own check left it. */
  readonly output: TaskOutput;
  /** Problems worth another attempt; warnings when there is none. */
  readonly soft?: readonly Diagnostic[];
  readonly empty?: VerifyResult["empty"];
  readonly writes: Readonly<Record<string, string | null>>;
  readonly diagnostics: readonly Diagnostic[];
  readonly recordedSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
  readonly staleSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * A signal for the op's own check: the user's stop ends it, a usage limit doesn't, because the
 * check costs no agent budget and saves what was already paid for.
 */
function checkSignal<Args>(job: JobRun<Args>): { signal: AbortSignal; done: () => void } {
  const stop = new AbortController();
  const onAbort = () => {
    if (!stoppedByLimit(job)) {
      stop.abort(job.signal.reason);
    }
  };
  const user = () => stop.abort(job.env.signal?.reason);
  if (job.signal.aborted) {
    onAbort();
  }
  job.signal.addEventListener("abort", onAbort, { once: true });
  job.env.signal?.addEventListener("abort", user, { once: true });
  return {
    signal: stop.signal,
    done() {
      job.signal.removeEventListener("abort", onAbort);
      job.env.signal?.removeEventListener("abort", user);
    },
  };
}

/** Runs the op's own check; a check that breaks is a problem with the output. */
async function verifyOutput<Args>(
  job: JobRun<Args>,
  op: AgentOpDefinition<Args>,
  task: TaskPlan,
  attempt: number,
  { output, assignments }: AssignResult,
  policy: SourcePolicy,
  state: TaskState,
): Promise<VerifyResult> {
  const { env, ctx, log } = job;
  if (op.verify === undefined) {
    return { output };
  }
  const avoid = avoidedSites(op, ctx);
  const { signal, done } = checkSignal(job);
  const readers = env.readers({ registry: env.registry, policy, blocked: avoid, signal });
  try {
    return await op.verify(ctx, task, {
      output,
      assignments,
      attempt,
      progress: state.progress,
      observed: state.observed,
      opened: state.opened,
      avoid,
      readers,
      openPage: (url) => {
        let page = state.pages.get(url);
        if (page === undefined) {
          page = env.openPage(url, { blocked: avoid, signal });
          state.pages.set(url, page);
        }
        return page;
      },
      log: (event) => {
        log.write(event);
      },
    });
  } catch (cause) {
    const message = `the output could not be checked: ${(cause as Error).message}`;
    return { output, diagnostics: [error("output.invalid", ".", ROOT_FIELD, message)] };
  } finally {
    done();
    await readers.close();
  }
}

/**
 * Turns a task's output into the writes to commit, and checks them: paths, ids, the op's own
 * check and sources (agent ops), then every gate on the rig as it would be.
 */
async function checkOutput<Args>(
  job: JobRun<Args>,
  task: TaskPlan,
  attempt: number,
  output: TaskOutput,
  observed: readonly ObservedRead[],
  state: TaskState,
): Promise<CheckedOutput> {
  const { op, env, ctx, log } = job;
  const diagnostics: Diagnostic[] = [
    ...(output.diagnostics ?? []),
    ...validateWrites(output.writes, task, op),
  ];
  if (op.mode === "agent") {
    for (const path of Object.keys(output.writes)) {
      if (SOURCES_FILE.test(path)) {
        diagnostics.push(
          error(
            "write.sources-file",
            path,
            ROOT_FIELD,
            "the runner writes sources.yaml itself; list the sources you used in the proposed sources file instead",
          ),
        );
      }
    }
  }
  if (diagnostics.some((d) => d.severity === "error")) {
    return { output, writes: output.writes, diagnostics };
  }

  // Exact writes (a revert) restore committed ids as they were.
  const assigned =
    op.exactWrites === true
      ? { output, assignments: [] }
      : assignIds(output, job.reservations, task.id);
  const practice = output.practiceIds;
  const reconciled = new Map(
    practice?.added.map((assignment) => [assignment.assigned, assignment]),
  );
  const assignments = assigned.assignments.map((assignment) =>
    assignment.namespace === "item"
      ? (reconciled.get(assignment.assigned) ?? assignment)
      : assignment,
  );
  if (
    assignments.length > 0 ||
    (practice !== undefined &&
      practice.kept.length + practice.retired.length + practice.added.length > 0)
  ) {
    log.write({
      type: "ids_assigned",
      taskId: task.id,
      attempt,
      assignments: op.exactWrites === true ? [...(practice?.added ?? [])] : assignments,
      ...(practice === undefined
        ? {}
        : {
            practice: {
              kept: [...practice.kept],
              retired: [...practice.retired],
              added: practice.added.map(({ assigned }) => assigned),
            },
          }),
    });
  }
  const policy = policyOf(job);
  let verified: VerifyResult = { output: assigned.output };
  let writable = task;
  if (op.mode === "agent" && op.verify !== undefined && policy !== undefined) {
    verified = await verifyOutput(job, op, task, attempt, assigned, policy, state);
    state.progress = verified.progress ?? state.progress;
    writable = { ...task, nodes: [...task.nodes, ...(verified.folders ?? [])] };
    diagnostics.push(
      ...(verified.diagnostics ?? []),
      ...validateWrites(verified.output.writes, writable, op),
    );
  }
  const result = {
    output: verified.output,
    ...(verified.soft === undefined ? {} : { soft: verified.soft }),
    ...(verified.empty === undefined ? {} : { empty: verified.empty }),
  };
  const writes: Record<string, string | null> = { ...verified.output.writes };
  if (diagnostics.some((d) => d.severity === "error")) {
    return { ...result, writes, diagnostics };
  }

  let recordedSourceIds: Map<string, Set<string>> | undefined;
  // Without a rig at HEAD, the recorder runs only when the agent proposed node sources.
  const proposedAny = Object.values(assigned.output.proposedSources ?? {}).some(
    (records) => records.length > 0,
  );
  const stale = assigned.output.staleSources ?? {};
  const staleSourceIds = new Map(Object.entries(stale).map(([node, ids]) => [node, new Set(ids)]));
  if (
    op.mode === "agent" &&
    capabilitiesOf(op, ctx).sources &&
    policy !== undefined &&
    (job.rig !== undefined || proposedAny)
  ) {
    const proposed: Record<string, ProposedSourceRecord[]> = {};
    for (const [node, records] of Object.entries(assigned.output.proposedSources ?? {})) {
      proposed[node] = [];
      for (const [index, record] of records.entries()) {
        const parsed = proposedSourceRecordSchema.safeParse(record);
        if (parsed.success) {
          proposed[node].push(parsed.data);
        } else {
          diagnostics.push(
            error(
              "source.proposed.invalid",
              `${NODES_DIR}/${node}/sources.yaml`,
              `records[${index}]`,
              `a proposed source record is not valid: ${parsed.error.issues[0]?.message ?? "invalid"}`,
            ),
          );
        }
      }
    }
    const rig = job.rig;
    const head = new Map(Object.keys(proposed).map((node) => [node, headRecords(rig, node)]));
    const readers = env.readers({
      registry: env.registry,
      policy,
      blocked: avoidedSites(op, job.ctx),
      signal: job.signal,
    });
    let recorded: Awaited<ReturnType<typeof recordSources>>;
    try {
      recorded = await recordSources({
        taskId: task.id,
        proposed,
        provided: (await state.provided)?.results,
        observed,
        head,
        stale,
        readers,
        clock: env.clock,
      });
    } finally {
      await readers.close();
    }
    for (const event of recorded.events) {
      log.write(event);
    }
    diagnostics.push(...recorded.diagnostics);
    for (const [node, records] of Object.entries(recorded.records)) {
      const known = head.get(node) ?? [];
      const fresh = records.filter((record) => !known.includes(record));
      const path = `${NODES_DIR}/${node}/sources.yaml`;
      const previous = writes[path] ?? (await ctx.readHead(path));
      const merged =
        mergeSourceRecords(previous ?? undefined, fresh, staleSourceIds.get(node)) ??
        "records: []\n";
      if (merged !== previous) {
        writes[path] = merged;
      }
    }
    const node = task.nodes[0];
    if (
      node &&
      rig &&
      output.requestDepths &&
      rangeExcludesBefore(rig.manifest.contract, FIELD_SINCE.requests)
    ) {
      const path = `nodes/${node}/sources.yaml`;
      const previous = writes[path] ?? (await ctx.readHead(path));
      const next = replaceRequests(previous, output.requestDepths, output.siteRequests ?? []);
      if (next !== undefined && previous !== next) writes[path] = next;
    }
    recordedSourceIds = new Map();
    const nodes = new Set([...task.nodes, ...Object.keys(proposed), ...writtenNodes(writes)]);
    for (const node of nodes) {
      recordedSourceIds.set(
        node,
        new Set([
          ...(recorded.recordedSourceIds.get(node) ?? []),
          ...headRecords(rig, node)
            .map((record) => record.id)
            .filter((id) => !staleSourceIds.get(node)?.has(id)),
        ]),
      );
    }
    diagnostics.push(...validateWrites(writes, writable, op));
  }

  const gate = await runGates(op, ctx, task, createOverlayReader(job.headReader, writes), {
    ...(job.rig === undefined ? {} : { previous: job.rig }),
    ...(recordedSourceIds === undefined ? {} : { recordedSourceIds }),
    staleSourceIds,
  });
  diagnostics.push(...gate.diagnostics);
  return {
    ...result,
    writes,
    diagnostics,
    staleSourceIds,
    ...(recordedSourceIds === undefined ? {} : { recordedSourceIds }),
  };
}

/**
 * Commits a task's writes under the repository lock: the gates run again if HEAD moved, the
 * target paths must still be clean, then the files are written and committed. Any failure
 * after writing restores the paths, so a failed task leaves the rig unchanged (plan §5).
 */
async function commitWrites<Args>(
  job: JobRun<Args>,
  task: TaskPlan,
  checked: CheckedOutput,
): Promise<{ readonly sha: string | null; readonly paths: readonly string[] }> {
  const { op, repo, ctx } = job;
  const { output } = checked;
  let writes = checked.writes;
  const trailers: Trailers = {
    "Rig-Op": op.name,
    "Rig-Op-Version": op.version,
    "Rig-Job": ctx.jobId,
    ...(job.undoParent ? { "Rig-Parent": job.undoParent } : {}),
    "Rig-Scope": task.scope,
    ...(op.mode === "agent" && ctx.agent !== undefined
      ? {
          "Rig-Agent": ctx.agent.adapter,
          "Rig-Agent-Version": ctx.agent.version,
          "Rig-Model": ctx.model ?? AGENT_DEFAULT_MODEL,
        }
      : {}),
    ...(output.reverts === undefined ? {} : { "Rig-Reverts": output.reverts }),
  };
  return withRepoLock(repo.gitCommonDir, job.lockInfo, async () => {
    const current = await readHead(repo);
    if (current.commit !== job.head.commit && current.commit !== null) {
      const reader = createGitRefReader({
        repoRoot: repo.repoRoot,
        rigPath: repo.rigPath,
        commit: current.commit,
      });
      const now = (await loadRig(reader)).rig;
      if (op.rebaseWrites !== undefined) {
        const { files } = await reader.list();
        writes = await op.rebaseWrites(ctx, task, writes, async (path) =>
          files.some((file) => file.path === path) ? reader.read(path) : undefined,
        );
        const outside = validateWrites(writes, task, op);
        if (outside[0] !== undefined) {
          throw new TaskCommitError(`${outside[0].code}: ${outside[0].message}`);
        }
      }
      const gate = await runGates(op, ctx, task, createOverlayReader(reader, writes), {
        ...(now === undefined && job.rig === undefined
          ? {}
          : { previous: now ?? (job.rig as Rig) }),
        ...(checked.recordedSourceIds === undefined
          ? {}
          : { recordedSourceIds: checked.recordedSourceIds }),
        ...(checked.staleSourceIds === undefined ? {} : { staleSourceIds: checked.staleSourceIds }),
      });
      const errors = gate.diagnostics.filter((d) => d.severity === "error");
      if (errors.length > 0) {
        throw new TaskCommitError(
          `the rig changed while the task ran and the result no longer passes: ${errors[0]?.code}: ${errors[0]?.message}`,
        );
      }
    }
    const paths = Object.keys(writes);
    const dirty = await statusPaths(
      repo,
      paths.map((path) => repoPath(repo, path)),
    );
    if (dirty.length > 0) {
      throw new TaskCommitError(
        `files the task would write changed while it ran: ${dirty.slice(0, 5).join(", ")}`,
      );
    }
    try {
      await writeIntoRig(
        ctx.rigDir,
        writes,
        op.exactWrites === true || op.preserveWriteText === true,
      );
      const subject = subjectFor(op, task, output);
      return { sha: await commitTask(repo, { paths, subject, trailers }), paths };
    } catch (cause) {
      await restorePaths(repo, paths);
      throw cause;
    }
  });
}

/** Soft problems as the next attempt sees them, or as a saved output reports them. */
function withSeverity(
  diagnostics: readonly Diagnostic[],
  severity: Diagnostic["severity"],
): Diagnostic[] {
  return diagnostics.map((d) => ({ ...d, severity }));
}

/**
 * One task from start to commit (plan §7 "The op pipeline"), with up to two retries for agent
 * ops: each retry gets the gate errors (or the agent error) as feedback. An output with only soft
 * problems is kept, and saved when no later attempt does better. Never throws for content
 * problems; the result says what happened. A failed task leaves the rig unchanged.
 */
export async function runTask<Args>(job: JobRun<Args>, task: TaskPlan): Promise<TaskResult> {
  const { op, log, env } = job;
  const maxAttempts = op.mode === "agent" ? MAX_AGENT_ATTEMPTS : 1;
  const state: TaskState = { observed: [], opened: [], pages: new Map() };
  let spent = 0;
  let attempts = 0;
  let feedback: Feedback | undefined;
  /** The latest output whose only problems were soft. */
  let kept: CheckedOutput | undefined;

  const end = (
    status: TaskStatus,
    extra: {
      commit?: string;
      error?: { code: string; message: string };
      stop?: TaskStop;
      notes?: readonly string[];
    } = {},
  ): TaskResult => {
    const node = task.nodes[0];
    const requests = state.requests ?? [];
    const saved =
      extra.commit !== undefined &&
      !!job.rig &&
      rangeExcludesBefore(job.rig.manifest.contract, FIELD_SINCE.requests);
    if (node)
      for (const { depth, ...request } of requests)
        log.write({
          type: "site_requested",
          taskId: task.id,
          node,
          level: depth,
          ...request,
          saved,
        });
    log.write({
      type: "task_end",
      taskId: task.id,
      status,
      attempts,
      ...(extra.error === undefined ? {} : { error: extra.error }),
    });
    return {
      id: task.id,
      scope: task.scope,
      status,
      attempts,
      costUsd: spent,
      ...(requests.length ? { siteRequests: requests } : {}),
      ...extra,
    };
  };

  const logGates = (diagnostics: readonly Diagnostic[]) => {
    const counts = countDiagnostics(diagnostics);
    log.write({
      type: "gate_result",
      taskId: task.id,
      attempt: attempts,
      ok: counts.errors === 0,
      errors: counts.errors,
      warnings: counts.warnings,
      diagnostics: diagnostics.slice(0, JOB_LOG_MAX_DIAGNOSTICS),
    });
    return counts;
  };

  /** Commits an output that passed. `failure` is why the run behind it ended early, if it did. */
  const save = async (
    checked: CheckedOutput,
    failure: { error?: { code: string; message: string }; stop?: TaskStop } = {},
  ): Promise<TaskResult> => {
    const stop = failure.stop === undefined ? {} : { stop: failure.stop };
    logGates([...checked.diagnostics, ...withSeverity(checked.soft ?? [], "warning")]);
    const notes =
      (checked.output.notes?.length ?? 0) > 0 ? { notes: checked.output.notes ?? [] } : {};
    if (Object.keys(checked.writes).length === 0) {
      if (failure.stop !== undefined && failure.error !== undefined) {
        return end("failed", { error: failure.error, ...stop });
      }
      if (checked.empty !== undefined) {
        const also =
          failure.error === undefined
            ? ""
            : `; the run also failed (${failure.error.code}): ${failure.error.message}`;
        const { code, message } = checked.empty;
        return end("failed", { error: { code, message: `${message}${also}` } });
      }
      return end("skipped", { ...notes, ...stop });
    }

    // A task already committing finishes; one that has not started its commit is cancelled,
    // unless only a usage limit stopped the job and the op saves what passed.
    const goesOn = op.mode === "agent" && op.savesPartialWork === true && stoppedByLimit(job);
    if (job.signal.aborted && !goesOn) {
      return end("cancelled", {
        error: { code: "aborted", message: "the job was stopped before this task committed" },
      });
    }
    let sha: string | null;
    let paths: readonly string[];
    try {
      ({ sha, paths } = await commitWrites(job, task, checked));
    } catch (cause) {
      return end("failed", {
        error: { code: "commit", message: (cause as Error).message },
        ...stop,
      });
    }
    if (sha === null) {
      return end("skipped", { ...notes, ...stop });
    }
    log.write({
      type: "commit",
      taskId: task.id,
      sha,
      scope: task.scope,
      committedAt: env.clock().toISOString(),
      paths: paths.map((path) => repoPath(job.repo, path)),
    });
    state.requests = checked.output.siteRequests ?? [];
    return end("succeeded", { commit: sha, ...notes, ...stop });
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (job.signal.aborted) {
      return kept !== undefined && stoppedByLimit(job)
        ? save(kept)
        : end("cancelled", {
            error: { code: "aborted", message: "the job was stopped before this task finished" },
          });
    }
    const left = job.budgetUsd - spent;
    if (kept !== undefined && left < MIN_ATTEMPT_BUDGET_USD) {
      return save(kept);
    }
    attempts = attempt;
    log.write({ type: "task_start", taskId: task.id, scope: task.scope, attempt });

    let outcome: AttemptOutcome;
    if (op.mode === "agent") {
      if (left < MIN_ATTEMPT_BUDGET_USD) {
        return end("failed", {
          error: {
            code: "budget_exceeded",
            message: `the task's budget of $${job.budgetUsd.toFixed(2)} is used up`,
          },
        });
      }
      const result = await agentAttempt(job, op, task, attempt, left, feedback, state);
      spent += result.costUsd;
      outcome = result.outcome;
    } else {
      try {
        outcome = { kind: "output", output: await op.apply(job.ctx, task), observed: [] };
      } catch (cause) {
        return end("failed", { error: { code: "op_failed", message: (cause as Error).message } });
      }
    }

    const canRetry = () =>
      attempt < maxAttempts &&
      job.budgetUsd - spent >= MIN_ATTEMPT_BUDGET_USD &&
      !job.signal.aborted;

    if (outcome.kind === "stage_error") {
      const { code, message } = outcome.problem;
      return kept === undefined
        ? end("failed", { error: { code, message } })
        : save(kept, { error: { code, message } });
    }
    if (outcome.kind === "stop") {
      return end("failed", {
        error: { code: outcome.stop.code, message: outcome.stop.message },
        stop: outcome.stop,
      });
    }
    if (outcome.kind === "agent_error") {
      const { code, message, partial } = outcome;
      if (code === "aborted" && !stoppedByLimit(job)) {
        return end("cancelled", { error: { code, message } });
      }
      const policy = AGENT_ERROR_POLICY[code];
      let stop: TaskStop | undefined;
      if (code === "usage_limited" || code === "isolation_violation" || policy.precondition) {
        stop = {
          code,
          message: stopMessage(code, message, outcome.resetsAt),
          exitCode: policy.precondition ? 3 : 1,
          ...(outcome.resetsAt === undefined ? {} : { resetsAt: outcome.resetsAt }),
        };
        if (code !== "usage_limited") {
          return end("failed", { error: { code, message }, stop });
        }
      }
      const failure = { error: { code, message }, ...(stop === undefined ? {} : { stop }) };
      let found: readonly Diagnostic[] = [];
      if (partial !== undefined) {
        const checked = await checkOutput(
          job,
          task,
          attempt,
          partial.output,
          partial.observed,
          state,
        );
        if (checked.diagnostics.some((d) => d.severity === "error")) {
          logGates([...checked.diagnostics, ...withSeverity(checked.soft ?? [], "error")]);
        } else if ((checked.soft?.length ?? 0) === 0) {
          return save(checked, failure);
        } else {
          kept = checked;
          found = withSeverity(checked.soft ?? [], "error");
        }
      }
      if (stop === undefined && policy.retryable && attempt < maxAttempts && !job.signal.aborted) {
        log.write({ type: "retry", taskId: task.id, attempt, reason: code });
        feedback = {
          diagnostics: found,
          agentError: { code, message },
          continuing: state.progress !== undefined,
        };
        continue;
      }
      if (kept !== undefined) {
        return save(kept, failure);
      }
      return code === "aborted" ? end("cancelled", failure) : end("failed", failure);
    }

    const checked: CheckedOutput =
      outcome.kind === "invalid"
        ? { output: { writes: {}, message: "" }, writes: {}, diagnostics: outcome.diagnostics }
        : await checkOutput(job, task, attempt, outcome.output, outcome.observed, state);
    const errors = checked.diagnostics.filter((d) => d.severity === "error");
    const soft = withSeverity(checked.soft ?? [], "error");
    if (errors.length > 0) {
      const counts = logGates([...checked.diagnostics, ...soft]);
      if (attempt < maxAttempts) {
        log.write({ type: "retry", taskId: task.id, attempt, reason: "gates" });
        feedback = {
          diagnostics: [...errors, ...soft],
          continuing: state.progress !== undefined,
        };
        continue;
      }
      if (kept !== undefined) {
        return save(kept);
      }
      const first = errors[0];
      return end("failed", {
        error: {
          code: "gates",
          message: `${counts.errors} gate error${counts.errors === 1 ? "" : "s"} after ${attempt} attempt${attempt === 1 ? "" : "s"}; first: ${first?.file} ${first?.code}: ${first?.message}`,
        },
      });
    }
    if (soft.length > 0 && canRetry()) {
      kept = checked;
      logGates([...checked.diagnostics, ...soft]);
      log.write({ type: "retry", taskId: task.id, attempt, reason: "gates" });
      feedback = { diagnostics: soft, continuing: state.progress !== undefined };
      continue;
    }
    return save(checked);
  }
  // Unreachable: every attempt returns or continues, and the last cannot continue.
  return end("failed", { error: { code: "attempts", message: "no attempts left" } });
}
