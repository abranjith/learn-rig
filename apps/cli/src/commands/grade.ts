import { randomBytes } from "node:crypto";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type GradeFollowUpFile,
  type GradeOutcome,
  gradeFollowUpFileSchema,
  gradeSubmissionFileSchema,
} from "@learn-rig/contract";
import {
  createJobIdFactory,
  dryRunCalibration,
  dryRunGrade,
  PipelineError,
  runCalibration,
  runGradeJob,
} from "@learn-rig/runner";
import { readConfig } from "@learn-rig/store";
import { type Command, Option } from "commander";
import { parse as parseYaml } from "yaml";
import type { z } from "zod";
import { UsageError } from "../errors.js";
import { formatCalibrationReport, formatGradeDryRun, gradeSummaryLine } from "../grade-print.js";
import { homeFor } from "../home.js";
import type { CliIo } from "../main.js";
import { createRunnerEnv, errorFor, gitEnvOf, jobOptionsFrom } from "../op-command.js";
import { resolveRig } from "../resolve-rig.js";

/** The largest answer file `rig grade` reads. */
export const MAX_GRADE_FILE_BYTES = 256 * 1024;

interface GradeOptions {
  readonly scenario?: string;
  readonly submission?: string;
  readonly calibrate?: boolean;
  readonly case?: string;
  readonly concurrency?: string;
  readonly followup?: string;
  readonly expectHash?: string;
  readonly out?: string;
  readonly json?: boolean;
  readonly dryRun?: boolean;
  readonly model?: string;
  readonly maxBudgetUsd?: string;
  readonly jobId?: string;
}

/**
 * Reads a YAML or JSON answer file and checks it against a schema. Problems name the file and
 * the field, never the text in it (answer text stays out of logs and error messages).
 */
export async function readAnswerFile<T>(
  cwd: string,
  path: string,
  schema: z.ZodType<T>,
  flag: string,
): Promise<T> {
  const full = resolve(cwd, path);
  let size: number;
  try {
    size = (await stat(full)).size;
  } catch {
    throw new UsageError(`${flag}: no such file: ${full}`);
  }
  if (size > MAX_GRADE_FILE_BYTES) {
    throw new UsageError(
      `${flag}: ${full} is ${size} bytes; the limit is ${MAX_GRADE_FILE_BYTES} bytes`,
    );
  }
  let raw: unknown;
  try {
    raw = parseYaml(await readFile(full, "utf8"));
  } catch {
    throw new UsageError(`${flag}: ${full} is not valid YAML or JSON`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.slice(0, 10).map((issue) => {
      const field = issue.path.map(String).join(".");
      return `  ${field === "" ? "(root)" : field}: ${issue.message}`;
    });
    throw new UsageError(`${flag}: ${full} does not fit:\n${lines.join("\n")}`);
  }
  return parsed.data;
}

/** Writes the outcome to a temporary file beside the target, then renames it (mode 0600). */
export async function writeOutcomeAtomically(path: string, outcome: GradeOutcome): Promise<void> {
  const temp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(outcome, null, 2)}\n`, { mode: 0o600 });
    await rename(temp, path);
  } catch (cause) {
    await rm(temp, { force: true });
    throw cause;
  }
}

export function registerGrade(program: Command, io: CliIo): void {
  const command = program
    .command("grade")
    .description("grade an answer to a boss scenario (read-only: changes nothing in the rig)")
    .argument("<rig>", "rig id or folder")
    .option("--scenario <id>", "the scenario to grade (with --calibrate: only its cases)")
    .option("--submission <file>", "the answer: YAML or JSON `{sections: {<id>: text}}`")
    .option(
      "--followup <file>",
      "round 2: YAML or JSON `{round1: <grade>, answers: [{question, text}]}`",
    )
    .option("--expect-hash <hash>", "refuse when the scenario's content hash differs")
    .option("--out <file>", "write the outcome there (JSON) and print one line")
    .option("--json", "print the outcome as JSON (the default without --out)")
    .option("--dry-run", "show what would run, without running it")
    .option(
      "--model <model>",
      "the model the agent uses (default: the rig's setting, else the agent's own)",
    )
    .option(
      "--max-budget-usd <usd>",
      "spending limit in US dollars, per case with --calibrate (default: the rig's setting, else 0.5)",
    )
    .option(
      "--calibrate",
      "grade the rig's hand-graded cases (calibration/<scenario>.yaml) and report the spread",
    )
    .option("--case <id>", "with --calibrate: only this case")
    .option(
      "--concurrency <n>",
      "with --calibrate: cases graded at once, 1–8 (default: the rig's setting, else 2)",
    );
  command.addOption(
    new Option("--job-id <ulid>", "the job id to use (set by learn-rig's own server)").hideHelp(),
  );
  command.action((rig: string, options: GradeOptions) =>
    options.calibrate === true
      ? runCalibrateCommand(io, rig, options)
      : runGradeCommand(io, rig, options),
  );
}

/** The rig folder and the runner environment of a grade command. */
async function gradeSetup(io: CliIo, rigArg: string) {
  const ctx = await homeFor(io);
  const config = await readConfig(ctx.home.path);
  let rigDir: string;
  try {
    rigDir = await resolveRig(rigArg, io, config);
  } catch (cause) {
    if (cause instanceof PipelineError) throw errorFor(cause.exitCode, cause.problems.join("\n"));
    throw cause;
  }
  const env = createRunnerEnv({
    io,
    config,
    layout: ctx.layout,
    agent: true,
    newJobId: createJobIdFactory(),
    gitEnv: gitEnvOf(io.env),
  });
  return { rigDir, env };
}

async function runCalibrateCommand(
  io: CliIo,
  rigArg: string,
  options: GradeOptions,
): Promise<void> {
  const notHere = [
    ["--submission", options.submission],
    ["--followup", options.followup],
    ["--expect-hash", options.expectHash],
    ["--out", options.out],
  ] as const;
  for (const [flag, value] of notHere) {
    if (value !== undefined) throw new UsageError(`${flag} does not apply to --calibrate`);
  }
  const { rigDir, env } = await gradeSetup(io, rigArg);
  const input = {
    rigDir,
    args: {
      calibrate: true,
      ...(options.scenario === undefined ? {} : { scenario: options.scenario }),
      ...(options.case === undefined ? {} : { case: options.case }),
    },
    options: jobOptionsFrom(options),
    env,
  };
  const json = options.json === true;
  if (options.dryRun === true) {
    const dry = await dryRunCalibration(input);
    if (json) {
      io.stdout.write(`${JSON.stringify(dry, null, 2)}\n`);
    } else if (dry.exitCode === 0 && dry.settings !== undefined) {
      const cases = (dry.cases ?? []).map((c) => `  ${c.scenario}/${c.case}`).join("\n");
      io.stdout.write(
        `would grade ${dry.cases?.length ?? 0} cases, ${dry.settings.concurrency} at once, at most $${dry.settings.budgetUsd.toFixed(2)} each:\n${cases}\n`,
      );
    }
    if (dry.exitCode !== 0) throw errorFor(dry.exitCode, dry.problems.join("\n"));
    return;
  }
  const result = await runCalibration(input);
  if (result.report !== undefined) {
    io.stdout.write(
      json ? `${JSON.stringify(result.report, null, 2)}\n` : formatCalibrationReport(result.report),
    );
  }
  if (result.exitCode !== 0) {
    throw errorFor(
      result.exitCode,
      result.problems.length > 0
        ? result.problems.join("\n")
        : "some cases could not be graded; see the report",
    );
  }
}

async function runGradeCommand(io: CliIo, rigArg: string, options: GradeOptions): Promise<void> {
  const scenarioId = options.scenario;
  const submissionPath = options.submission;
  if (scenarioId === undefined || submissionPath === undefined) {
    throw new UsageError("rig grade needs --scenario and --submission (or --calibrate)");
  }
  const calibrateOnly = [
    ["--case", options.case],
    ["--concurrency", options.concurrency],
  ] as const;
  for (const [flag, value] of calibrateOnly) {
    if (value !== undefined) throw new UsageError(`${flag} applies to --calibrate only`);
  }
  const round: 1 | 2 = options.followup === undefined ? 1 : 2;
  const out = options.out === undefined ? undefined : resolve(io.cwd, options.out);
  const finish = async (outcome: GradeOutcome, exitCode: number) => {
    if (out !== undefined) {
      await writeOutcomeAtomically(out, outcome);
      io.stdout.write(`${gradeSummaryLine(scenarioId, round, outcome)}\n`);
    } else {
      io.stdout.write(`${JSON.stringify(outcome, null, 2)}\n`);
    }
    if (exitCode !== 0) {
      throw errorFor(exitCode, outcome.ok ? "not graded" : `not graded (${outcome.error.code})`);
    }
  };

  const { rigDir, env } = await gradeSetup(io, rigArg);

  let submission: { sections: Record<string, string> };
  let followUp: GradeFollowUpFile | undefined;
  try {
    submission = await readAnswerFile(
      io.cwd,
      submissionPath,
      gradeSubmissionFileSchema,
      "--submission",
    );
    followUp =
      options.followup === undefined
        ? undefined
        : await readAnswerFile(io.cwd, options.followup, gradeFollowUpFileSchema, "--followup");
  } catch (cause) {
    if (cause instanceof UsageError && out !== undefined && options.dryRun !== true) {
      await writeOutcomeAtomically(out, {
        ok: false,
        error: { code: "invalid_input", message: cause.message.slice(0, 2000) },
      });
    }
    throw cause;
  }

  const input = {
    rigDir,
    args: {
      scenario: scenarioId,
      round,
      ...(options.expectHash === undefined ? {} : { expectHash: options.expectHash }),
    },
    submission,
    followUp,
    options: jobOptionsFrom(options),
    env,
  };

  if (options.dryRun === true) {
    const dry = await dryRunGrade(input);
    io.stdout.write(
      options.json === true ? `${JSON.stringify(dry, null, 2)}\n` : formatGradeDryRun(dry),
    );
    if (dry.exitCode !== 0) {
      throw errorFor(dry.exitCode, "the dry run found problems; a real run would not start");
    }
    return;
  }

  const result = await runGradeJob(input);
  await finish(result.outcome, result.exitCode);
}
