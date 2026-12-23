import { mkdir, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  countDiagnostics,
  type Diagnostic,
  error,
  JOB_LOG_MAX_DIAGNOSTICS,
  loadRig,
  NODES_DIR,
  type Rig,
  type RigReader,
  ROOT_FIELD,
  type SourcePolicy,
  type SourceRecord,
} from "@learn-rig/contract";
import { z } from "zod";
import { AGENT_ERROR_POLICY } from "../agent/adapter.js";
import type { AgentErrorCode, AgentRunSpec, AgentSandboxProfile } from "../agent/types.js";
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
import { assignIds } from "../ids/assign.js";
import type { IdReservations } from "../ids/reserve.js";
import type { JobLog, JobLogDraft } from "../job/log.js";
import type { LockInfo } from "../locks/lock-file.js";
import { withRepoLock } from "../locks/repo-lock.js";
import {
  type AgentOpDefinition,
  type OpContext,
  type OpDefinition,
  type TaskOutput,
  type TaskPlan,
  validateWrites,
} from "../ops/types.js";
import { buildSandboxProfile } from "../profile/build-profile.js";
import { startPagesFiles } from "../sources/check-pages.js";
import { observeReads } from "../sources/observe.js";
import {
  PAGE_TOOL_MAX_URL_CHARS,
  type PageToolEndpoint,
  type PageToolHandle,
  pageText,
} from "../sources/page-tool.js";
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
  readonly exitCode: 1 | 3;
  readonly resetsAt?: string;
}

export type TaskStatus = "succeeded" | "failed" | "cancelled" | "skipped";

export interface TaskResult {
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
  readonly agentError?: { readonly code: string; readonly message: string };
}

type AttemptOutcome =
  | {
      readonly kind: "output";
      readonly output: TaskOutput;
      readonly observed: readonly ObservedRead[];
    }
  | {
      readonly kind: "agent_error";
      readonly code: AgentErrorCode;
      readonly message: string;
      readonly resetsAt?: string;
    }
  | { readonly kind: "stage_error"; readonly problem: Diagnostic }
  | { readonly kind: "invalid"; readonly diagnostics: readonly Diagnostic[] }
  | { readonly kind: "stop"; readonly stop: TaskStop };

const SOURCES_FILE = /^nodes\/([^/]+)\/sources\.yaml$/;
const MAX_FEEDBACK = 50;

/** The retry section appended to the prompt: the gate problems and the agent error, if any. */
export function feedbackSection(feedback: Feedback): string {
  const lines = [
    "",
    "",
    "## Problems found in your previous attempt",
    "",
    "The runner checked what you produced last time and found the problems below. This folder holds a fresh copy of the task; do the task again and fix them.",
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

/**
 * The source policy an agent op runs under: the rig's at HEAD, else the op's own (an op that
 * creates the rig, FEAT-005). Undefined for a deterministic op or when neither exists.
 */
function policyOf<Args>(job: JobRun<Args>): SourcePolicy | undefined {
  if (job.rig !== undefined) {
    return job.rig.manifest.sourcePolicy;
  }
  return job.op.mode === "agent" ? job.op.sourcePolicy?.(job.ctx) : undefined;
}

/** Runs the agent once in a fresh staging folder and collects what it produced. */
async function agentAttempt<Args>(
  job: JobRun<Args>,
  op: AgentOpDefinition<Args>,
  task: TaskPlan,
  attempt: number,
  budgetUsd: number,
  feedback: Feedback | undefined,
): Promise<{ outcome: AttemptOutcome; costUsd: number }> {
  const { env, ctx, log } = job;
  const adapter = env.adapter;
  const policy = policyOf(job);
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
      const staged = await op.stage(ctx, task);
      if (staged.problem !== undefined) {
        return { outcome: { kind: "stage_error", problem: staged.problem }, costUsd: 0 };
      }
      // Source-enabled ops receive the rig’s starting pages as reading hints.
      await writeStagedFiles(dir, {
        ...startPagesFiles(op.capabilities.sources ? ctx.head?.manifest.startPages : undefined),
        ...staged.files,
      });
      const built = buildSandboxProfile(op.capabilities, policy, env.registry, dir, env.platform);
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
        !op.capabilities.sources &&
        !op.capabilities.files.read &&
        !op.capabilities.files.write &&
        !op.capabilities.webSearch &&
        !op.capabilities.openWeb;
      const redact = promptOnly || op.redactAgentContent === true;
      let pageTool: PageToolHandle | undefined;
      if (profile.web.open) {
        try {
          pageTool = await env.pageTool({
            signal: job.signal,
            onPage: (page) => log.write(webPageEvent(task.id, attempt, page)),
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
            feedback,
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
      if (!attemptResult.ok) {
        return {
          outcome: {
            kind: "agent_error",
            code: attemptResult.code,
            message: attemptResult.message,
            ...(attemptResult.resetsAt === undefined ? {} : { resetsAt: attemptResult.resetsAt }),
          },
          costUsd: attemptResult.costUsd,
        };
      }
      const { run, costUsd } = attemptResult;
      const observed = observeReads(run.events, profile, env.platform);
      for (const ignored of observed.ignored) {
        env.logger.debug({ taskId: task.id, ...ignored }, "tool call is not a source read");
      }
      let output: TaskOutput;
      try {
        output = await op.collect(ctx, task, {
          dir,
          reservations: job.reservations,
          taskId: task.id,
          ...(run.structuredOutput === undefined ? {} : { output: run.structuredOutput.value }),
          read: (path) => readStagedFile(dir, path),
        });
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
  readonly writes: Readonly<Record<string, string | null>>;
  readonly diagnostics: readonly Diagnostic[];
  readonly recordedSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
  readonly staleSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Turns a task's output into the writes to commit, and checks them: paths, ids, sources (agent
 * ops), then every gate on the rig as it would be.
 */
async function checkOutput<Args>(
  job: JobRun<Args>,
  task: TaskPlan,
  attempt: number,
  output: TaskOutput,
  observed: readonly ObservedRead[],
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
    return { writes: output.writes, diagnostics };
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
  const writes: Record<string, string | null> = { ...assigned.output.writes };

  let recordedSourceIds: Map<string, Set<string>> | undefined;
  const policy = policyOf(job);
  // Without a rig at HEAD, the recorder runs only when the agent proposed node sources.
  const proposedAny = Object.values(assigned.output.proposedSources ?? {}).some(
    (records) => records.length > 0,
  );
  const stale = assigned.output.staleSources ?? {};
  const staleSourceIds = new Map(Object.entries(stale).map(([node, ids]) => [node, new Set(ids)]));
  if (
    op.mode === "agent" &&
    op.capabilities.sources &&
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
    const readers = env.readers({ registry: env.registry, policy, signal: job.signal });
    let recorded: Awaited<ReturnType<typeof recordSources>>;
    try {
      recorded = await recordSources({
        taskId: task.id,
        proposed,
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
    diagnostics.push(...validateWrites(writes, task, op));
  }

  const gate = await runGates(op, ctx, task, createOverlayReader(job.headReader, writes), {
    ...(job.rig === undefined ? {} : { previous: job.rig }),
    ...(recordedSourceIds === undefined ? {} : { recordedSourceIds }),
    staleSourceIds,
  });
  diagnostics.push(...gate.diagnostics);
  return {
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
  output: TaskOutput,
  checked: CheckedOutput,
): Promise<string | null> {
  const { op, repo, ctx } = job;
  const paths = Object.keys(checked.writes);
  const trailers: Trailers = {
    "Rig-Op": op.name,
    "Rig-Op-Version": op.version,
    "Rig-Job": ctx.jobId,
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
      const gate = await runGates(op, ctx, task, createOverlayReader(reader, checked.writes), {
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
        checked.writes,
        op.exactWrites === true || op.preserveWriteText === true,
      );
      return await commitTask(repo, { paths, subject: subjectFor(op, task, output), trailers });
    } catch (cause) {
      await restorePaths(repo, paths);
      throw cause;
    }
  });
}

/**
 * One task from start to commit (plan §7 "The op pipeline"), with up to two retries for agent
 * ops: each retry gets the gate errors (or the agent error) as feedback. Never throws for
 * content problems; the result says what happened. A failed task leaves the rig unchanged.
 */
export async function runTask<Args>(job: JobRun<Args>, task: TaskPlan): Promise<TaskResult> {
  const { op, log, env } = job;
  const maxAttempts = op.mode === "agent" ? MAX_AGENT_ATTEMPTS : 1;
  let spent = 0;
  let attempts = 0;
  let feedback: Feedback | undefined;

  const end = (
    status: TaskStatus,
    extra: {
      commit?: string;
      error?: { code: string; message: string };
      stop?: TaskStop;
      notes?: readonly string[];
    } = {},
  ): TaskResult => {
    log.write({
      type: "task_end",
      taskId: task.id,
      status,
      attempts,
      ...(extra.error === undefined ? {} : { error: extra.error }),
    });
    return { id: task.id, scope: task.scope, status, attempts, costUsd: spent, ...extra };
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (job.signal.aborted) {
      return end("cancelled", {
        error: { code: "aborted", message: "the job was stopped before this task finished" },
      });
    }
    attempts = attempt;
    log.write({ type: "task_start", taskId: task.id, scope: task.scope, attempt });

    let outcome: AttemptOutcome;
    if (op.mode === "agent") {
      const left = job.budgetUsd - spent;
      if (left < MIN_ATTEMPT_BUDGET_USD) {
        return end("failed", {
          error: {
            code: "budget_exceeded",
            message: `the task's budget of $${job.budgetUsd.toFixed(2)} is used up`,
          },
        });
      }
      const result = await agentAttempt(job, op, task, attempt, left, feedback);
      spent += result.costUsd;
      outcome = result.outcome;
    } else {
      try {
        outcome = { kind: "output", output: await op.apply(job.ctx, task), observed: [] };
      } catch (cause) {
        return end("failed", { error: { code: "op_failed", message: (cause as Error).message } });
      }
    }

    if (outcome.kind === "stage_error") {
      return end("failed", {
        error: { code: outcome.problem.code, message: outcome.problem.message },
      });
    }
    if (outcome.kind === "stop") {
      return end("failed", {
        error: { code: outcome.stop.code, message: outcome.stop.message },
        stop: outcome.stop,
      });
    }
    if (outcome.kind === "agent_error") {
      const { code, message } = outcome;
      if (code === "aborted") {
        return end("cancelled", { error: { code, message } });
      }
      const policy = AGENT_ERROR_POLICY[code];
      if (code === "usage_limited" || code === "isolation_violation" || policy.precondition) {
        const stop: TaskStop = {
          code,
          message: stopMessage(code, message, outcome.resetsAt),
          exitCode: policy.precondition ? 3 : 1,
          ...(outcome.resetsAt === undefined ? {} : { resetsAt: outcome.resetsAt }),
        };
        return end("failed", { error: { code, message }, stop });
      }
      if (policy.retryable && attempt < maxAttempts) {
        log.write({ type: "retry", taskId: task.id, attempt, reason: code });
        feedback = { diagnostics: [], agentError: { code, message } };
        continue;
      }
      return end("failed", { error: { code, message } });
    }

    const checked =
      outcome.kind === "invalid"
        ? { writes: {}, diagnostics: outcome.diagnostics }
        : await checkOutput(job, task, attempt, outcome.output, outcome.observed);
    const counts = countDiagnostics(checked.diagnostics);
    log.write({
      type: "gate_result",
      taskId: task.id,
      attempt,
      ok: counts.errors === 0,
      errors: counts.errors,
      warnings: counts.warnings,
      diagnostics: checked.diagnostics.slice(0, JOB_LOG_MAX_DIAGNOSTICS),
    });
    if (counts.errors > 0) {
      const errors = checked.diagnostics.filter((d) => d.severity === "error");
      if (attempt < maxAttempts) {
        log.write({ type: "retry", taskId: task.id, attempt, reason: "gates" });
        feedback = { diagnostics: errors };
        continue;
      }
      const first = errors[0];
      return end("failed", {
        error: {
          code: "gates",
          message: `${counts.errors} gate error${counts.errors === 1 ? "" : "s"} after ${attempt} attempt${attempt === 1 ? "" : "s"}; first: ${first?.file} ${first?.code}: ${first?.message}`,
        },
      });
    }
    const notes =
      outcome.kind === "output" && (outcome.output.notes?.length ?? 0) > 0
        ? { notes: outcome.output.notes ?? [] }
        : {};
    if (outcome.kind !== "output" || Object.keys(checked.writes).length === 0) {
      return end("skipped", notes);
    }

    // A task already committing finishes; one that has not started its commit is cancelled.
    if (job.signal.aborted) {
      return end("cancelled", {
        error: { code: "aborted", message: "the job was stopped before this task committed" },
      });
    }
    let sha: string | null;
    try {
      sha = await commitWrites(job, task, outcome.output, checked);
    } catch (cause) {
      return end("failed", { error: { code: "commit", message: (cause as Error).message } });
    }
    if (sha === null) {
      return end("skipped", notes);
    }
    log.write({
      type: "commit",
      taskId: task.id,
      sha,
      scope: task.scope,
      committedAt: env.clock().toISOString(),
      paths: Object.keys(checked.writes).map((path) => repoPath(job.repo, path)),
    });
    return end("succeeded", { commit: sha, ...notes });
  }
  // Unreachable: every attempt returns or continues, and the last cannot continue.
  return end("failed", { error: { code: "attempts", message: "no attempts left" } });
}
