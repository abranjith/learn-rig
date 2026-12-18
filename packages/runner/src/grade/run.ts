import {
  answerSectionsSchema,
  buildGradeResult,
  checkGrade,
  countDiagnostics,
  type Diagnostic,
  type FollowUpAnswers,
  GRADE_FILE,
  type GradeAgentOutput,
  type GradeFailure,
  type GradeFailureCode,
  type GradeFollowUpFile,
  type GradeOutcome,
  type GradeResult,
  type GradeRoundArgs,
  gradeAgentOutputSchema,
  gradeArgsSchema,
  gradeFollowUpFileSchema,
  JOB_LOG_MAX_DIAGNOSTICS,
  loadRig,
  openProperties,
  type PracticeItem,
  type Rig,
  type ScenarioPayload,
  scenarioItems,
  scoreGrade,
  ulidSchema,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { AGENT_ERROR_POLICY, AgentPreflightError } from "../agent/adapter.js";
import { NO_TOOLS } from "../agent/profile.js";
import type { AgentInfo, AgentInvocationDescription, AgentRunSpec } from "../agent/types.js";
import { createJobLog, type JobLog, type JobLogDraft } from "../job/log.js";
import { gradeOp } from "../ops/grade.js";
import { runAgentAttempt } from "../pipeline/agent-attempt.js";
import {
  AGENT_DEFAULT_MODEL,
  type ExitCode,
  type JobOptions,
  MAX_AGENT_ATTEMPTS,
  MIN_ATTEMPT_BUDGET_USD,
  PipelineError,
  type RunnerEnv,
} from "../pipeline/context.js";
import { type JobStatus, jobSettings } from "../pipeline/job.js";
import { withStaging } from "../pipeline/staging.js";
import { buildRunSpec, type Feedback } from "../pipeline/task.js";
import { parseStructured } from "../practice/structured.js";
import { loadSkill } from "../skills/load.js";
import { gradePrompt } from "./prompt.js";

/** The one task of a grade job. */
export const GRADE_TASK_ID = "grade";
const MAX_FAILURE_MESSAGE = 2000;

/** What `rig grade` was given: the arguments plus the parsed answer files. */
export interface GradeJobInput {
  readonly rigDir: string;
  /** `{scenario, round?, expectHash?}` (validated with `gradeArgsSchema`). */
  readonly args: unknown;
  /** The round-1 answer, by template section id. */
  readonly submission: { readonly sections: Readonly<Record<string, string>> };
  /** Round 2: the round-1 grade and the answers to its questions. */
  readonly followUp?: GradeFollowUpFile | undefined;
  readonly options: JobOptions;
  readonly env: RunnerEnv;
}

export interface GradeJobResult {
  readonly jobId: string;
  readonly status: JobStatus;
  readonly exitCode: ExitCode;
  readonly outcome: GradeOutcome;
  readonly costUsd: number;
  /** Agent attempts made (0 when preflight stopped the job). */
  readonly attempts: number;
  /** Every preflight problem (empty when the job ran). */
  readonly problems: readonly string[];
  /** The job log, when the job got past preflight. */
  readonly logPath?: string;
}

interface GradeProblem {
  readonly exitCode: 2 | 3;
  readonly code: GradeFailureCode;
  readonly message: string;
}

/** Everything a grade round needs, after preflight. */
export interface GradePlan {
  readonly rig: Rig;
  readonly args: GradeRoundArgs;
  readonly item: PracticeItem;
  readonly scenario: ScenarioPayload;
  readonly sections: Readonly<Record<string, string>>;
  readonly round1?: GradeResult;
  readonly answers?: FollowUpAnswers;
  readonly agent: AgentInfo;
  readonly settings: { readonly budgetUsd: number; readonly model?: string };
}

function clip(message: string): string {
  return message.length > MAX_FAILURE_MESSAGE
    ? `${message.slice(0, MAX_FAILURE_MESSAGE - 1)}…`
    : message;
}

function failure(code: GradeFailureCode, message: string, resetsAt?: string): GradeOutcome {
  const error: GradeFailure = {
    code,
    message: clip(message),
    ...(resetsAt === undefined ? {} : { resetsAt }),
  };
  return { ok: false, error };
}

/** Where a zod issue points, for a problem message. */
function issuesOf(
  label: string,
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string[] {
  return issues.map((issue) => {
    const where = issue.path.map(String).join(".");
    return `${label}${where === "" ? "" : ` ${where}`}: ${issue.message}`;
  });
}

/** True when a diagnostic concerns the given practice item. */
function concernsItem(diagnostic: Diagnostic, item: PracticeItem): boolean {
  if (diagnostic.file !== item.file) return false;
  const prefix = `items[${item.index}]`;
  return diagnostic.field === prefix || diagnostic.field.startsWith(`${prefix}.`);
}

/** Problems with a round-1 grade the learner brings back for round 2 (tampering included). */
function round1Problems(
  scenarioId: string,
  item: PracticeItem,
  scenario: ScenarioPayload,
  round1: GradeResult,
  answers: FollowUpAnswers,
): GradeProblem[] {
  const out: GradeProblem[] = [];
  const bad = (message: string) =>
    out.push({ exitCode: 2, code: "invalid_input", message: `the follow-up file: ${message}` });
  if (round1.scenario.id !== scenarioId) {
    bad(`its round-1 grade is for ${round1.scenario.id}, not ${scenarioId}`);
    return out;
  }
  if (round1.scenario.contentHash !== item.contentHash) {
    out.push({
      exitCode: 3,
      code: "scenario_changed",
      message: `the scenario ${scenarioId} changed since round 1; start the scenario again`,
    });
    return out;
  }
  if (round1.round !== 1) bad("its grade is not a round-1 grade");
  const verdicts = new Map(
    round1.dimensions
      .flatMap((d) => d.properties)
      .map((p) => [p.id, { met: p.met, evidence: p.evidence }] as const),
  );
  const rescored = scoreGrade(scenario.rubric, verdicts);
  const shape = (dims: GradeResult["dimensions"]) =>
    JSON.stringify(
      dims.map((d) => [d.id, d.score, d.maxScore, d.properties.map((p) => [p.id, p.points])]),
    );
  if (
    shape(rescored.dimensions) !== shape(round1.dimensions) ||
    rescored.score !== round1.score ||
    rescored.maxScore !== round1.maxScore ||
    rescored.passPoints !== round1.passPoints ||
    rescored.passed !== round1.passed
  ) {
    bad("its round-1 grade does not match the scenario's rubric");
  }
  if (openProperties(scenario, 2, round1).length === 0) {
    bad("round 1 met every property; there is nothing to follow up");
  }
  const asked = new Set(round1.followUps.map((f) => f.n));
  for (const answer of answers) {
    if (!asked.has(answer.question)) {
      bad(`round 1 asked no question ${answer.question}`);
    }
  }
  return out;
}

/**
 * Checks everything before a grade round runs and lists every problem at once (FEAT-012
 * TASK-003). Reads the rig from the working tree: no git, no lock, no clean-tree check (D1).
 */
export async function gradePreflight(
  input: Omit<GradeJobInput, "options"> & { readonly options: JobOptions },
): Promise<{ plan?: GradePlan; problems: GradeProblem[] }> {
  const { rigDir, env, options } = input;
  const problems: GradeProblem[] = [];
  const usage = (message: string) => problems.push({ exitCode: 2, code: "invalid_input", message });

  if (options.jobId !== undefined && !ulidSchema.safeParse(options.jobId).success) {
    usage(`${options.jobId} is not a valid job id (a 26-character ULID)`);
  }
  let args: GradeRoundArgs | undefined;
  const parsedArgs = gradeArgsSchema.safeParse(input.args);
  if (!parsedArgs.success) {
    for (const message of issuesOf("invalid grade arguments", parsedArgs.error.issues)) {
      usage(message);
    }
  } else if ("calibrate" in parsedArgs.data) {
    usage("calibration runs with runCalibration, not as a grade round");
  } else {
    args = parsedArgs.data;
  }

  let rig: Rig | undefined;
  let diagnostics: Diagnostic[] = [];
  try {
    const loaded = await loadRig(await createFsReader(rigDir));
    if (loaded.compatibility === "incompatible") {
      problems.push({
        exitCode: 3,
        code: "rig_unavailable",
        message:
          "the rig needs a newer learn-rig (its contract or kind versions are not supported); update learn-rig",
      });
    } else if (loaded.rig === undefined) {
      problems.push({
        exitCode: 2,
        code: "rig_unavailable",
        message: `the rig cannot be loaded; see \`rig validate ${rigDir}\``,
      });
    } else {
      rig = loaded.rig;
      diagnostics = [...loaded.diagnostics, ...validateRig(loaded.rig)];
    }
  } catch (cause) {
    problems.push({
      exitCode: 3,
      code: "rig_unavailable",
      message: `the rig folder cannot be read: ${(cause as Error).message}`,
    });
  }

  let item: PracticeItem | undefined;
  let scenario: ScenarioPayload | undefined;
  if (rig !== undefined && args !== undefined) {
    const id = args.scenario;
    const found = scenarioItems(rig).get(id);
    if (found === undefined) {
      const other = [...rig.content.values()]
        .flatMap((content) => content.practice)
        .find((practice) => practice.id === id);
      usage(
        other === undefined
          ? `the rig has no scenario ${id}`
          : `${id} is a ${other.kind}, not a scenario`,
      );
    } else if (found.item.retired) {
      usage(`the scenario ${id} is retired`);
    } else {
      const itemErrors = diagnostics.filter(
        (d) => d.severity === "error" && concernsItem(d, found.item),
      );
      if (found.payload === undefined || itemErrors.length > 0) {
        usage(
          `the scenario ${id} has errors; see \`rig validate ${rigDir}\`${itemErrors
            .slice(0, 5)
            .map((d) => `\n  ${d.file} ${d.field} [${d.code}] ${d.message}`)
            .join("")}`,
        );
      } else {
        item = found.item;
        scenario = found.payload;
      }
    }
  }

  const sectionsParsed = answerSectionsSchema.safeParse(input.submission.sections);
  let sections: Record<string, string> | undefined;
  if (!sectionsParsed.success) {
    for (const message of issuesOf("the submission", sectionsParsed.error.issues)) usage(message);
  } else {
    sections = sectionsParsed.data;
  }
  if (scenario !== undefined && sections !== undefined) {
    const expected = scenario.template.map((section) => section.id);
    const given = Object.keys(sections);
    const missing = expected.filter((id) => !given.includes(id));
    const extra = given.filter((id) => !expected.includes(id));
    if (missing.length > 0) usage(`the submission is missing sections: ${missing.join(", ")}`);
    if (extra.length > 0) usage(`the submission has unknown sections: ${extra.join(", ")}`);
  }

  let round1: GradeResult | undefined;
  let answers: FollowUpAnswers | undefined;
  if (args !== undefined) {
    if (args.round === 1 && input.followUp !== undefined) {
      usage("a follow-up file is for round 2");
    } else if (args.round === 2 && input.followUp === undefined) {
      usage("round 2 needs the follow-up file (the round-1 grade and the answers)");
    } else if (args.round === 2) {
      const parsed = gradeFollowUpFileSchema.safeParse(input.followUp);
      if (!parsed.success) {
        for (const message of issuesOf("the follow-up file", parsed.error.issues)) usage(message);
      } else if (item !== undefined && scenario !== undefined) {
        const found = round1Problems(
          args.scenario,
          item,
          scenario,
          parsed.data.round1,
          parsed.data.answers,
        );
        problems.push(...found);
        if (found.length === 0) {
          round1 = parsed.data.round1;
          answers = parsed.data.answers;
        }
      }
    }
    if (
      args.expectHash !== undefined &&
      item !== undefined &&
      args.expectHash !== item.contentHash
    ) {
      problems.push({
        exitCode: 3,
        code: "scenario_changed",
        message: `the scenario ${args.scenario} changed since it was opened; reload it`,
      });
    }
  }

  let agent: AgentInfo | undefined;
  if (env.adapter === undefined) {
    problems.push({
      exitCode: 3,
      code: "agent_unavailable",
      message: "no agent is configured; set one with `rig config set agent <id>`",
    });
  } else {
    try {
      agent = await env.adapter.preflight();
    } catch (cause) {
      if (!(cause instanceof AgentPreflightError)) throw cause;
      problems.push({ exitCode: 3, code: "agent_unavailable", message: cause.message });
    }
  }

  let settings: GradePlan["settings"] | undefined;
  try {
    const all = jobSettings(gradeOp, rig?.manifest.ops, { ...options, concurrency: 1 });
    settings = {
      budgetUsd: all.budgetUsd,
      ...(all.model === undefined ? {} : { model: all.model }),
    };
  } catch (cause) {
    if (!(cause instanceof PipelineError)) throw cause;
    for (const message of cause.problems) usage(message);
  }

  if (
    problems.length > 0 ||
    rig === undefined ||
    args === undefined ||
    item === undefined ||
    scenario === undefined ||
    sections === undefined ||
    agent === undefined ||
    settings === undefined
  ) {
    return { problems };
  }
  return {
    problems,
    plan: {
      rig,
      args,
      item,
      scenario,
      sections,
      ...(round1 === undefined ? {} : { round1 }),
      ...(answers === undefined ? {} : { answers }),
      agent,
      settings,
    },
  };
}

/** The outcome of a preflight that found problems: exit 2 when any is a usage problem. */
function preflightFailure(jobId: string, problems: readonly GradeProblem[]): GradeJobResult {
  const exitCode: 2 | 3 = problems.some((p) => p.exitCode === 2) ? 2 : 3;
  const first = problems.find((p) => p.exitCode === exitCode) ?? problems[0];
  return {
    jobId,
    status: "failed",
    exitCode,
    outcome: failure(first?.code ?? "invalid_input", problems.map((p) => p.message).join("\n")),
    costUsd: 0,
    attempts: 0,
    problems: problems.map((p) => p.message),
  };
}

function runSpecFor(
  plan: GradePlan,
  prompt: string,
  instructions: string,
  workspace: string,
  budgetUsd: number,
  feedback: Feedback | undefined,
  timeoutMs: number | undefined,
): AgentRunSpec {
  return buildRunSpec(
    gradeOp,
    {
      args: plan.args,
      ...(plan.settings.model === undefined ? {} : { model: plan.settings.model }),
    },
    { prompt, instructions, profile: NO_TOOLS(workspace), budgetUsd, feedback, timeoutMs },
  );
}

function promptFor(plan: GradePlan): string {
  return gradePrompt({
    rig: plan.rig,
    scenarioId: plan.args.scenario,
    scenario: plan.scenario,
    round: plan.args.round,
    sections: plan.sections,
    ...(plan.round1 === undefined ? {} : { round1: plan.round1 }),
    ...(plan.answers === undefined ? {} : { answers: plan.answers }),
  });
}

/** Checks one structured output: the schema, then the grade gates. */
export function checkGradeOutput(
  plan: Pick<GradePlan, "scenario" | "args" | "sections" | "round1" | "answers">,
  output: unknown,
): { value: GradeAgentOutput; diagnostics: Diagnostic[] } | { diagnostics: Diagnostic[] } {
  const parsed = parseStructured(output, gradeAgentOutputSchema, GRADE_FILE, "grade.output");
  if ("diagnostics" in parsed) return { diagnostics: parsed.diagnostics };
  const diagnostics = checkGrade({
    scenario: plan.scenario,
    round: plan.args.round,
    sections: plan.sections,
    ...(plan.round1 === undefined ? {} : { round1: plan.round1 }),
    ...(plan.answers === undefined ? {} : { answers: plan.answers }),
    output: parsed.value,
  });
  return { value: parsed.value, diagnostics };
}

interface RoundResult {
  readonly status: JobStatus;
  readonly exitCode: ExitCode;
  readonly outcome: GradeOutcome;
  readonly attempts: number;
  readonly costUsd: number;
}

/**
 * Grades one answer with up to three attempts sharing the budget (FEAT-012 TASK-003): each
 * retry gets the gate errors or the agent error as feedback. Logs one task; never logs answer
 * text (the run is redacted, and diagnostics never quote).
 */
export async function gradeTask(input: {
  readonly plan: GradePlan;
  readonly env: RunnerEnv;
  readonly log: JobLog;
  readonly jobId: string;
  readonly taskId: string;
  readonly scope: string;
  readonly instructions: string;
  readonly signal: AbortSignal;
}): Promise<RoundResult> {
  const { plan, env, log, taskId, signal } = input;
  const prompt = promptFor(plan);
  let spent = 0;
  let attempts = 0;
  let feedback: Feedback | undefined;
  const end = (
    status: "succeeded" | "failed" | "cancelled",
    exitCode: ExitCode,
    outcome: GradeOutcome,
  ): RoundResult => {
    log.write({
      type: "task_end",
      taskId,
      status,
      attempts,
      ...(outcome.ok
        ? {}
        : { error: { code: outcome.error.code, message: outcome.error.message } }),
    });
    return { status, exitCode, outcome, attempts, costUsd: spent };
  };

  for (let attempt = 1; attempt <= MAX_AGENT_ATTEMPTS; attempt += 1) {
    if (signal.aborted) {
      return end("cancelled", 1, failure("interrupted", "the grade was stopped"));
    }
    const left = plan.settings.budgetUsd - spent;
    if (left < MIN_ATTEMPT_BUDGET_USD) {
      return end(
        "failed",
        1,
        failure("agent_failed", `the budget of $${plan.settings.budgetUsd.toFixed(2)} is used up`),
      );
    }
    attempts = attempt;
    log.write({ type: "task_start", taskId, scope: input.scope, attempt });
    const adapter = env.adapter;
    if (adapter === undefined) {
      return end("failed", 3, failure("agent_unavailable", "no agent is configured"));
    }
    const result = await withStaging(
      {
        tmpDir: env.tmpDir,
        jobId: input.jobId,
        taskId,
        keep: env.keepStaging === true,
        logger: env.logger,
      },
      (dir) =>
        runAgentAttempt({
          adapter,
          spec: runSpecFor(
            plan,
            prompt,
            input.instructions,
            dir,
            left,
            feedback,
            env.agentTimeoutMs,
          ),
          log,
          taskId,
          attempt,
          redact: true,
          signal,
        }),
    );
    spent += result.costUsd;

    if (!result.ok) {
      const { code, message } = result;
      if (code === "aborted" || signal.aborted) {
        return end("cancelled", 1, failure("interrupted", "the grade was stopped"));
      }
      if (code === "usage_limited") {
        return end(
          "failed",
          1,
          failure(
            "usage_limited",
            result.resetsAt === undefined
              ? "the agent's usage limit is reached; try again later"
              : `the agent's usage limit is reached; it resets at ${result.resetsAt}`,
            result.resetsAt,
          ),
        );
      }
      if (code === "auth_required") {
        return end("failed", 3, failure("auth_required", message));
      }
      const policy = AGENT_ERROR_POLICY[code];
      if (policy.precondition) {
        return end("failed", 3, failure("agent_unavailable", message));
      }
      if (policy.retryable && attempt < MAX_AGENT_ATTEMPTS) {
        log.write({ type: "retry", taskId, attempt, reason: code });
        feedback = { diagnostics: [], agentError: { code, message } };
        continue;
      }
      return end("failed", 1, failure("agent_failed", `the grader failed (${code}): ${message}`));
    }

    const checked = checkGradeOutput(plan, result.run.structuredOutput?.value);
    const counts = countDiagnostics(checked.diagnostics);
    log.write({
      type: "gate_result",
      taskId,
      attempt,
      ok: counts.errors === 0,
      errors: counts.errors,
      warnings: counts.warnings,
      diagnostics: checked.diagnostics.slice(0, JOB_LOG_MAX_DIAGNOSTICS),
    });
    if (counts.errors > 0 || !("value" in checked)) {
      const errors = checked.diagnostics.filter((d) => d.severity === "error");
      if (attempt < MAX_AGENT_ATTEMPTS) {
        log.write({ type: "retry", taskId, attempt, reason: "gates" });
        feedback = { diagnostics: errors };
        continue;
      }
      const first = errors[0];
      return end(
        "failed",
        1,
        failure(
          "invalid_output",
          `the grader's output failed ${counts.errors} check${counts.errors === 1 ? "" : "s"} after ${attempt} attempts; first: ${first?.code}: ${first?.message}`,
        ),
      );
    }
    const graded = buildGradeResult({
      scenarioId: plan.args.scenario,
      contentHash: plan.item.contentHash,
      scenario: plan.scenario,
      round: plan.args.round,
      output: checked.value,
      ...(plan.round1 === undefined ? {} : { round1: plan.round1 }),
      grader: {
        opVersion: gradeOp.version,
        agent: plan.agent.adapter,
        agentVersion: plan.agent.version,
        model: plan.settings.model ?? AGENT_DEFAULT_MODEL,
      },
    });
    return end("succeeded", 0, { ok: true, result: graded });
  }
  // Unreachable: every iteration returns or continues before the last attempt ends.
  return end("failed", 1, failure("agent_failed", "the grader made no attempt"));
}

/** Opens a job log that also feeds `env.onEvent`. */
export function openGradeLog(env: RunnerEnv, jobId: string): JobLog {
  const jobLog = createJobLog(env.jobsDir, jobId, {
    clock: () => env.clock().getTime(),
    logger: env.logger,
  });
  return {
    path: jobLog.path,
    write(draft: JobLogDraft) {
      const event = jobLog.write(draft);
      if (event !== undefined) env.onEvent?.(event);
      return event;
    },
    close: () => jobLog.close(),
  };
}

/**
 * `rig grade`: grades one round of a boss scenario (FEAT-012 TASK-003). A read-only agent op
 * outside the commit pipeline: no git, no rig lock, no writes to the rig. Preflight problems
 * come back as a failed outcome with exit 2 or 3 and no job log; everything else is logged.
 */
export async function runGradeJob(input: GradeJobInput): Promise<GradeJobResult> {
  const { env, options } = input;
  const pre = await gradePreflight(input);
  const jobId =
    options.jobId !== undefined && ulidSchema.safeParse(options.jobId).success
      ? options.jobId
      : env.newJobId();
  const plan = pre.plan;
  if (plan === undefined) return preflightFailure(jobId, pre.problems);

  const instructions = (await loadSkill(gradeOp.skill, gradeOp.version, env.skillsDir))
    .instructions;
  const log = openGradeLog(env, jobId);
  try {
    log.write({
      type: "job_start",
      op: gradeOp.name,
      opVersion: gradeOp.version,
      origin: options.origin ?? "cli",
      rig: { uuid: plan.rig.manifest.uuid, id: plan.rig.manifest.id, path: input.rigDir },
      args: { scenario: plan.args.scenario, round: plan.args.round },
      agent: { adapter: plan.agent.adapter, version: plan.agent.version },
      ...(plan.settings.model === undefined ? {} : { model: plan.settings.model }),
      concurrency: 1,
      maxBudgetUsd: plan.settings.budgetUsd,
    });
    const signal = env.signal ?? new AbortController().signal;
    const round = await gradeTask({
      plan,
      env,
      log,
      jobId,
      taskId: GRADE_TASK_ID,
      scope: `scenario:${plan.args.scenario}/round:${plan.args.round}`,
      instructions,
      signal,
    });
    log.write({
      type: "job_end",
      status: round.status,
      exitCode: round.exitCode,
      commits: 0,
      costUsd: round.costUsd,
    });
    return {
      jobId,
      status: round.status,
      exitCode: round.exitCode,
      outcome: round.outcome,
      costUsd: round.costUsd,
      attempts: round.attempts,
      problems: [],
      logPath: log.path,
    };
  } finally {
    log.close();
  }
}

/** What `rig grade --dry-run` reports: the invocation, never the answer. */
export interface GradeDryRun {
  readonly jobId: string;
  readonly exitCode: ExitCode;
  readonly problems: readonly string[];
  readonly scenario?: { readonly id: string; readonly contentHash: string; readonly round: 1 | 2 };
  readonly agent?: AgentInfo;
  readonly settings?: { readonly budgetUsd: number; readonly model?: string };
  readonly invocation?: AgentInvocationDescription;
  readonly promptChars?: number;
}

/** Preflight, then what the agent would be run with. No log and no agent run. */
export async function dryRunGrade(input: GradeJobInput): Promise<GradeDryRun> {
  const { env, options } = input;
  const pre = await gradePreflight(input);
  const jobId =
    options.jobId !== undefined && ulidSchema.safeParse(options.jobId).success
      ? options.jobId
      : env.newJobId();
  const plan = pre.plan;
  if (plan === undefined || env.adapter === undefined) {
    const failed = preflightFailure(jobId, pre.problems);
    return { jobId, exitCode: failed.exitCode, problems: failed.problems };
  }
  const instructions = (await loadSkill(gradeOp.skill, gradeOp.version, env.skillsDir))
    .instructions;
  const prompt = promptFor(plan);
  const spec = runSpecFor(
    plan,
    prompt,
    instructions,
    env.tmpDir,
    plan.settings.budgetUsd,
    undefined,
    env.agentTimeoutMs,
  );
  return {
    jobId,
    exitCode: 0,
    problems: [],
    scenario: {
      id: plan.args.scenario,
      contentHash: plan.item.contentHash,
      round: plan.args.round,
    },
    agent: plan.agent,
    settings: plan.settings,
    invocation: env.adapter.describe(spec, plan.agent),
    promptChars: prompt.length,
  };
}
