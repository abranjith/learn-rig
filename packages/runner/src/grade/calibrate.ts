import {
  CALIBRATION_DIR,
  type CalibrateArgs,
  type Diagnostic,
  type GradeFailure,
  type GradeResult,
  gradeArgsSchema,
  loadRig,
  type Rig,
  type ScenarioPayload,
  scenarioItems,
  scoreGrade,
  ulidSchema,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import pLimit from "p-limit";
import { AgentPreflightError } from "../agent/adapter.js";
import type { AgentInfo } from "../agent/types.js";
import { gradeOp } from "../ops/grade.js";
import {
  type ExitCode,
  type JobOptions,
  PipelineError,
  type RunnerEnv,
} from "../pipeline/context.js";
import { type JobStatus, jobSettings } from "../pipeline/job.js";
import { loadSkill } from "../skills/load.js";
import { type GradePlan, gradeTask, openGradeLog } from "./run.js";

/** One hand-graded case, graded (or not) by the grader. */
export interface CalibrationCaseInput {
  readonly scenario: string;
  readonly case: string;
  /** The properties the hand grade marks met. */
  readonly met: readonly string[];
  readonly grade?: GradeResult;
  readonly error?: GradeFailure;
  readonly costUsd: number;
}

export interface CalibrationDimensionResult {
  readonly id: string;
  readonly label: string;
  readonly hand: number;
  readonly grader?: number;
  readonly diff?: number;
}

export interface CalibrationCaseResult {
  readonly scenario: string;
  readonly case: string;
  readonly graded: boolean;
  readonly error?: GradeFailure;
  readonly dimensions: readonly CalibrationDimensionResult[];
  /** Properties where the grader agreed with the hand grade, out of all of them. */
  readonly propertyAgreement?: { readonly agreed: number; readonly total: number };
  readonly handPassed: boolean;
  readonly graderPassed?: boolean;
  readonly costUsd: number;
}

export interface CalibrationDimensionSummary {
  readonly scenario: string;
  readonly id: string;
  readonly label: string;
  readonly cases: number;
  readonly meanAbsDiff: number;
  readonly maxDiff: number;
  /** Share of cases within ±1 point (0–1). */
  readonly withinOne: number;
}

export interface CalibrationReport {
  readonly cases: readonly CalibrationCaseResult[];
  readonly dimensions: readonly CalibrationDimensionSummary[];
  readonly overall: {
    readonly graded: number;
    readonly failed: number;
    readonly dimensionsWithinOne: number;
    readonly dimensionsTotal: number;
    readonly propertyAgreement: { readonly agreed: number; readonly total: number };
    readonly passAgreement: { readonly agreed: number; readonly total: number };
    readonly costUsd: number;
    /** Every dimension of every graded case within ±1 point (plan §9); false with none graded. */
    readonly withinTarget: boolean;
  };
}

/**
 * Compares the grader with the hand grades (FEAT-012 TASK-005). Pure. A case that could not be
 * graded is listed with its error and left out of the statistics.
 */
export function calibrationReport(
  cases: readonly CalibrationCaseInput[],
  scenarios: ReadonlyMap<string, ScenarioPayload>,
): CalibrationReport {
  const results: CalibrationCaseResult[] = [];
  const perDimension = new Map<
    string,
    { scenario: string; id: string; label: string; diffs: number[] }
  >();
  for (const input of cases) {
    const scenario = scenarios.get(input.scenario);
    if (scenario === undefined) continue;
    const handMet = new Set(input.met);
    const hand = scoreGrade(
      scenario.rubric,
      new Map(input.met.map((id) => [id, { met: true, evidence: [] }] as const)),
    );
    const grade = input.grade;
    if (grade === undefined) {
      results.push({
        scenario: input.scenario,
        case: input.case,
        graded: false,
        ...(input.error === undefined ? {} : { error: input.error }),
        dimensions: hand.dimensions.map((d) => ({ id: d.id, label: d.label, hand: d.score })),
        handPassed: hand.passed,
        costUsd: input.costUsd,
      });
      continue;
    }
    const graderScores = new Map(grade.dimensions.map((d) => [d.id, d.score]));
    const graderMet = new Set(
      grade.dimensions.flatMap((d) => d.properties.filter((p) => p.met).map((p) => p.id)),
    );
    const dimensions = hand.dimensions.map((d) => {
      const grader = graderScores.get(d.id) ?? 0;
      const diff = grader - d.score;
      const key = `${input.scenario}\u0000${d.id}`;
      const entry = perDimension.get(key) ?? {
        scenario: input.scenario,
        id: d.id,
        label: d.label,
        diffs: [],
      };
      entry.diffs.push(diff);
      perDimension.set(key, entry);
      return { id: d.id, label: d.label, hand: d.score, grader, diff };
    });
    const ids = hand.dimensions.flatMap((d) => d.properties.map((p) => p.id));
    const agreed = ids.filter((id) => handMet.has(id) === graderMet.has(id)).length;
    results.push({
      scenario: input.scenario,
      case: input.case,
      graded: true,
      dimensions,
      propertyAgreement: { agreed, total: ids.length },
      handPassed: hand.passed,
      graderPassed: grade.passed,
      costUsd: input.costUsd,
    });
  }

  const dimensions: CalibrationDimensionSummary[] = [...perDimension.values()].map((entry) => {
    const abs = entry.diffs.map(Math.abs);
    return {
      scenario: entry.scenario,
      id: entry.id,
      label: entry.label,
      cases: abs.length,
      meanAbsDiff: abs.reduce((sum, d) => sum + d, 0) / abs.length,
      maxDiff: Math.max(...abs),
      withinOne: abs.filter((d) => d <= 1).length / abs.length,
    };
  });
  const graded = results.filter((r) => r.graded);
  const allDiffs = graded.flatMap((r) => r.dimensions.map((d) => Math.abs(d.diff ?? 0)));
  const dimensionsWithinOne = allDiffs.filter((d) => d <= 1).length;
  return {
    cases: results,
    dimensions,
    overall: {
      graded: graded.length,
      failed: results.length - graded.length,
      dimensionsWithinOne,
      dimensionsTotal: allDiffs.length,
      propertyAgreement: {
        agreed: graded.reduce((sum, r) => sum + (r.propertyAgreement?.agreed ?? 0), 0),
        total: graded.reduce((sum, r) => sum + (r.propertyAgreement?.total ?? 0), 0),
      },
      passAgreement: {
        agreed: graded.filter((r) => r.handPassed === r.graderPassed).length,
        total: graded.length,
      },
      costUsd: results.reduce((sum, r) => sum + r.costUsd, 0),
      withinTarget: graded.length > 0 && dimensionsWithinOne === allDiffs.length,
    },
  };
}

export interface CalibrationInput {
  readonly rigDir: string;
  /** `{calibrate: true, scenario?, case?}`. */
  readonly args: unknown;
  readonly options: JobOptions;
  readonly env: RunnerEnv;
}

export interface CalibrationResult {
  readonly jobId: string;
  readonly status: JobStatus;
  readonly exitCode: ExitCode;
  readonly problems: readonly string[];
  readonly report?: CalibrationReport;
  readonly costUsd: number;
  readonly logPath?: string;
}

interface SelectedCase {
  readonly scenario: string;
  readonly case: string;
  readonly met: readonly string[];
  readonly plan: GradePlan;
}

interface CalibrationPlan {
  readonly rig: Rig;
  readonly args: CalibrateArgs;
  readonly cases: readonly SelectedCase[];
  readonly scenarios: ReadonlyMap<string, ScenarioPayload>;
  readonly agent: AgentInfo;
  readonly settings: {
    readonly budgetUsd: number;
    readonly concurrency: number;
    readonly model?: string;
  };
}

function listDiagnostics(diagnostics: readonly Diagnostic[]): string {
  return diagnostics
    .slice(0, 20)
    .map((d) => `  ${d.file} ${d.field} [${d.code}] ${d.message}`)
    .join("\n");
}

/** Checks the calibration files and picks the cases; every problem is listed at once. */
async function calibrationPreflight(
  input: CalibrationInput,
): Promise<{ plan?: CalibrationPlan; problems: { exitCode: 2 | 3; message: string }[] }> {
  const { env, options, rigDir } = input;
  const problems: { exitCode: 2 | 3; message: string }[] = [];
  const usage = (message: string) => problems.push({ exitCode: 2, message });
  if (options.jobId !== undefined && !ulidSchema.safeParse(options.jobId).success) {
    usage(`${options.jobId} is not a valid job id (a 26-character ULID)`);
  }
  let args: CalibrateArgs | undefined;
  const parsed = gradeArgsSchema.safeParse(input.args);
  if (!parsed.success || !("calibrate" in parsed.data)) {
    usage("invalid calibration arguments: expected {calibrate: true, scenario?, case?}");
  } else {
    args = parsed.data;
  }

  let rig: Rig | undefined;
  let diagnostics: Diagnostic[] = [];
  try {
    const loaded = await loadRig(await createFsReader(rigDir));
    if (loaded.compatibility === "incompatible") {
      problems.push({
        exitCode: 3,
        message:
          "the rig needs a newer learn-rig (its contract or kind versions are not supported); update learn-rig",
      });
    } else if (loaded.rig === undefined) {
      usage(`the rig cannot be loaded; see \`rig validate ${rigDir}\``);
    } else {
      rig = loaded.rig;
      diagnostics = [...loaded.diagnostics, ...validateRig(loaded.rig)];
    }
  } catch (cause) {
    problems.push({
      exitCode: 3,
      message: `the rig folder cannot be read: ${(cause as Error).message}`,
    });
  }

  const cases: Omit<SelectedCase, "plan">[] = [];
  const scenarios = new Map<string, ScenarioPayload>();
  const sources = new Map<string, Omit<GradePlan, "agent" | "settings" | "sections" | "args">>();
  if (rig !== undefined && args !== undefined) {
    const files = rig.calibration.filter(
      (file) => args.scenario === undefined || file.scenario === args.scenario,
    );
    const paths = new Set(files.map((file) => file.file));
    const bad = diagnostics.filter((d) => d.code.startsWith("calibration.") && paths.has(d.file));
    if (files.length === 0) {
      usage(
        `no calibration cases${args.scenario === undefined ? "" : ` for ${args.scenario}`}; add ${CALIBRATION_DIR}/<scenario>.yaml (see docs)`,
      );
    } else if (bad.length > 0) {
      usage(
        `the calibration files have ${bad.length} problem${bad.length === 1 ? "" : "s"}:\n${listDiagnostics(bad)}`,
      );
    } else {
      const items = scenarioItems(rig);
      for (const file of files) {
        const found = items.get(file.scenario);
        if (found?.payload === undefined || found.item.retired) {
          usage(`${file.file}: the scenario ${file.scenario} cannot be graded`);
          continue;
        }
        scenarios.set(file.scenario, found.payload);
        sources.set(file.scenario, { rig, item: found.item, scenario: found.payload });
        for (const entry of file.cases) {
          if (args.case !== undefined && entry.id !== args.case) continue;
          cases.push({ scenario: file.scenario, case: entry.id, met: entry.met });
        }
      }
      if (args.case !== undefined && cases.length === 0) {
        usage(
          `no calibration case ${args.case}; add it to ${CALIBRATION_DIR}/<scenario>.yaml (see docs)`,
        );
      }
    }
  }

  let agent: AgentInfo | undefined;
  if (env.adapter === undefined) {
    problems.push({
      exitCode: 3,
      message: "no agent is configured; set one with `rig config set agent <id>`",
    });
  } else {
    try {
      agent = await env.adapter.preflight();
    } catch (cause) {
      if (!(cause instanceof AgentPreflightError)) throw cause;
      problems.push({ exitCode: 3, message: cause.message });
    }
  }

  let settings: CalibrationPlan["settings"] | undefined;
  try {
    settings = jobSettings(gradeOp, rig?.manifest.ops, options);
  } catch (cause) {
    if (!(cause instanceof PipelineError)) throw cause;
    for (const message of cause.problems) usage(message);
  }

  if (
    problems.length > 0 ||
    rig === undefined ||
    args === undefined ||
    agent === undefined ||
    settings === undefined
  ) {
    return { problems };
  }
  const answers = new Map(
    rig.calibration.flatMap((file) =>
      file.cases.map((entry) => [`${file.scenario}\u0000${entry.id}`, entry.answer] as const),
    ),
  );
  const plannedAgent = agent;
  const plannedSettings = settings;
  return {
    problems,
    plan: {
      rig,
      args,
      scenarios,
      agent,
      settings,
      cases: cases.map((entry) => {
        const source = sources.get(entry.scenario);
        if (source === undefined) throw new Error(`no scenario ${entry.scenario}`);
        return {
          ...entry,
          plan: {
            ...source,
            args: { scenario: entry.scenario, round: 1 as const },
            sections: answers.get(`${entry.scenario}\u0000${entry.case}`) ?? {},
            agent: plannedAgent,
            settings: {
              budgetUsd: plannedSettings.budgetUsd,
              ...(plannedSettings.model === undefined ? {} : { model: plannedSettings.model }),
            },
          },
        };
      }),
    },
  };
}

/**
 * `rig grade --calibrate`: grades every hand-graded case as round 1 and reports the spread
 * (FEAT-012 TASK-005). One job log with one task per case; the budget applies per case. Exit 0
 * when every case was graded, whatever the spread; 1 when any case failed to grade.
 */
export async function runCalibration(input: CalibrationInput): Promise<CalibrationResult> {
  const { env, options } = input;
  const pre = await calibrationPreflight(input);
  const jobId =
    options.jobId !== undefined && ulidSchema.safeParse(options.jobId).success
      ? options.jobId
      : env.newJobId();
  const plan = pre.plan;
  if (plan === undefined) {
    const exitCode: 2 | 3 = pre.problems.some((p) => p.exitCode === 2) ? 2 : 3;
    return {
      jobId,
      status: "failed",
      exitCode,
      problems: pre.problems.map((p) => p.message),
      costUsd: 0,
    };
  }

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
      args: { ...plan.args },
      agent: { adapter: plan.agent.adapter, version: plan.agent.version },
      ...(plan.settings.model === undefined ? {} : { model: plan.settings.model }),
      concurrency: plan.settings.concurrency,
      maxBudgetUsd: plan.settings.budgetUsd,
    });
    const stopper = new AbortController();
    const signal =
      env.signal === undefined ? stopper.signal : AbortSignal.any([env.signal, stopper.signal]);
    const limit = pLimit(plan.settings.concurrency);
    let stopCode: ExitCode | undefined;
    const graded = await Promise.all(
      plan.cases.map((entry, index) =>
        limit(async () => {
          const round = await gradeTask({
            plan: entry.plan,
            env,
            log,
            jobId,
            taskId: `case-${index + 1}`,
            scope: `calibrate:${entry.scenario}/${entry.case}`,
            instructions,
            signal,
          });
          // A usage limit or a missing login stops the cases that have not started.
          const error = round.outcome.ok ? undefined : round.outcome.error;
          if (
            error !== undefined &&
            (error.code === "usage_limited" || round.exitCode === 3) &&
            stopCode === undefined
          ) {
            stopCode = round.exitCode;
            stopper.abort();
          }
          return { entry, round };
        }),
      ),
    );
    const report = calibrationReport(
      graded.map(({ entry, round }) => ({
        scenario: entry.scenario,
        case: entry.case,
        met: entry.met,
        ...(round.outcome.ok ? { grade: round.outcome.result } : { error: round.outcome.error }),
        costUsd: round.costUsd,
      })),
      plan.scenarios,
    );
    const costUsd = report.overall.costUsd;
    const cancelled = env.signal?.aborted === true && stopCode === undefined;
    const status: JobStatus = cancelled
      ? "cancelled"
      : report.overall.failed > 0
        ? "failed"
        : "succeeded";
    const exitCode: ExitCode = stopCode ?? (status === "succeeded" ? 0 : 1);
    log.write({ type: "job_end", status, exitCode, commits: 0, costUsd });
    return { jobId, status, exitCode, problems: [], report, costUsd, logPath: log.path };
  } finally {
    log.close();
  }
}

/** What `rig grade --calibrate --dry-run` reports: the cases that would be graded. */
export interface CalibrationDryRun {
  readonly jobId: string;
  readonly exitCode: ExitCode;
  readonly problems: readonly string[];
  readonly cases?: readonly { readonly scenario: string; readonly case: string }[];
  readonly agent?: AgentInfo;
  readonly settings?: CalibrationPlan["settings"];
}

/** Preflight, then the cases a calibration run would grade. No log and no agent run. */
export async function dryRunCalibration(input: CalibrationInput): Promise<CalibrationDryRun> {
  const pre = await calibrationPreflight(input);
  const jobId =
    input.options.jobId !== undefined && ulidSchema.safeParse(input.options.jobId).success
      ? input.options.jobId
      : input.env.newJobId();
  const plan = pre.plan;
  if (plan === undefined) {
    return {
      jobId,
      exitCode: pre.problems.some((p) => p.exitCode === 2) ? 2 : 3,
      problems: pre.problems.map((p) => p.message),
    };
  }
  return {
    jobId,
    exitCode: 0,
    problems: [],
    cases: plan.cases.map((entry) => ({ scenario: entry.scenario, case: entry.case })),
    agent: plan.agent,
    settings: plan.settings,
  };
}
