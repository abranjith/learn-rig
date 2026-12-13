import { tmpdir } from "node:os";
import {
  createAgentAdapter,
  createJobIdFactory,
  createLogger,
  createSourceReaders,
  dryRunJob,
  type JobOptions,
  type OpDefinition,
  PipelineError,
  type RunnerEnv,
  runJob,
  toAgentPlatform,
} from "@learn-rig/runner";
import { readConfig } from "@learn-rig/store";
import { type Command, Option } from "commander";
import { OpFailedError, PreconditionError, type RigCliError, UsageError } from "./errors.js";
import { homeFor } from "./home.js";
import { type CliIo, readCliVersion } from "./main.js";
import { createProgressPrinter, formatDryRun, formatJobSummary } from "./progress.js";
import { resolveRig } from "./resolve-rig.js";

/** The common op flags (plan §5), as commander parses them. */
export interface OpFlags {
  readonly json?: boolean;
  readonly dryRun?: boolean;
  readonly model?: string;
  readonly concurrency?: string;
  readonly maxBudgetUsd?: string;
  readonly jobId?: string;
}

/**
 * Adds the flags every op command has: `--json` and `--dry-run`; for agent ops also the model,
 * concurrency and budget flags; and a hidden job id flag the server uses (data_model.md `job.id`).
 */
export function addOpOptions(cmd: Command, options: { readonly agent: boolean }): Command {
  cmd
    .option("--json", "print the result as JSON")
    .option("--dry-run", "show what would run, without running it");
  if (options.agent) {
    cmd
      .option(
        "--model <model>",
        "the model the agent uses (default: the rig's setting, else the agent's own)",
      )
      .option("--concurrency <n>", "tasks run at once, 1–8 (default: the rig's setting, else 2)")
      .option(
        "--max-budget-usd <usd>",
        "spending limit per task in US dollars (default: the rig's setting, else 1)",
      );
  }
  cmd.addOption(
    new Option("--job-id <ulid>", "the job id to use (set by learn-rig's own server)").hideHelp(),
  );
  return cmd;
}

function parseNumber(
  value: string | undefined,
  flag: string,
  integer: boolean,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const number = Number(value);
  if (value.trim() === "" || !Number.isFinite(number) || (integer && !Number.isInteger(number))) {
    throw new UsageError(
      `${flag} expects ${integer ? "a whole number" : "a number"}; got "${value}"`,
    );
  }
  return number;
}

/** Job options from the flags; the job id flag marks a job started by the shell. */
export function jobOptionsFrom(flags: OpFlags): JobOptions {
  const concurrency = parseNumber(flags.concurrency, "--concurrency", true);
  const maxBudgetUsd = parseNumber(flags.maxBudgetUsd, "--max-budget-usd", false);
  return {
    origin: flags.jobId === undefined ? "cli" : "shell",
    ...(flags.jobId === undefined ? {} : { jobId: flags.jobId }),
    ...(flags.model === undefined ? {} : { model: flags.model }),
    ...(concurrency === undefined ? {} : { concurrency }),
    ...(maxBudgetUsd === undefined ? {} : { maxBudgetUsd }),
  };
}

function errorFor(exitCode: number, message: string): RigCliError {
  if (exitCode === 2) {
    return new UsageError(message);
  }
  if (exitCode === 3) {
    return new PreconditionError(message);
  }
  return new OpFailedError(message);
}

/** The git variables of the caller's environment, passed on to every git call. */
function gitEnvOf(env: CliIo["env"]): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => entry[0].startsWith("GIT_") && entry[1] !== undefined,
    ),
  );
}

/** Finds the rig folder an op runs on, when it is not simply the rig argument (`revert`). */
export type RigLocator = (input: {
  readonly jobsDir: string;
  readonly resolve: (arg: string) => Promise<string>;
}) => Promise<string>;

export interface OpOutput {
  /** Printed instead of the summary when the job made no commit. */
  readonly emptyMessage?: string;
  /** A note printed after a successful job's summary (not with the JSON output). */
  readonly afterSuccess?: (rigDir: string) => Promise<string | undefined>;
}

/**
 * Runs (or dry-runs) an op from the command line: resolves the rig, reads the config, builds
 * the runner environment (the configured agent, pino at `RIG_LOG_LEVEL`, the user's source
 * registry) and prints progress, or the result as JSON.
 */
export async function runOpCommand<Args>(
  io: CliIo,
  op: OpDefinition<Args>,
  rig: string | RigLocator,
  args: unknown,
  flags: OpFlags,
  output: OpOutput = {},
): Promise<void> {
  const ctx = await homeFor(io);
  const config = await readConfig(ctx.home.path);
  let rigDir: string;
  try {
    rigDir =
      typeof rig === "string"
        ? await resolveRig(rig, io, config)
        : await rig({ jobsDir: ctx.layout.jobs, resolve: (arg) => resolveRig(arg, io, config) });
  } catch (cause) {
    if (cause instanceof PipelineError) {
      throw errorFor(cause.exitCode, cause.problems.join("\n"));
    }
    throw cause;
  }
  const options = jobOptionsFrom(flags);
  const version = readCliVersion();
  const json = flags.json === true;
  const printer = createProgressPrinter((line) => io.stdout.write(`${line}\n`));
  const env: RunnerEnv = {
    ...(op.mode === "agent"
      ? { adapter: createAgentAdapter(config.settings.agent ?? "claude-code") }
      : {}),
    registry: config.sources,
    jobsDir: ctx.layout.jobs,
    locksDir: ctx.layout.locks,
    tmpDir: tmpdir(),
    logger: createLogger({
      ...(io.env.RIG_LOG_LEVEL === undefined ? {} : { level: io.env.RIG_LOG_LEVEL }),
      destination: { write: (line: string) => void io.stderr.write(line) },
    }),
    clock: () => new Date(),
    newJobId: createJobIdFactory(),
    platform: toAgentPlatform(process.platform),
    readers: (setup) =>
      createSourceReaders({ ...setup, userAgent: `learn-rig/${version}`, clientVersion: version }),
    signal: io.signal,
    gitEnv: gitEnvOf(io.env),
    keepStaging: io.env.RIG_KEEP_STAGING === "1",
    ...(json ? {} : { onEvent: printer }),
  };

  if (flags.dryRun === true) {
    const result = await dryRunJob(op, rigDir, args, options, env);
    io.stdout.write(json ? `${JSON.stringify(result, null, 2)}\n` : formatDryRun(result));
    if (result.exitCode !== 0) {
      throw errorFor(result.exitCode, "the dry run found problems; a real run would not start");
    }
    return;
  }

  let result: Awaited<ReturnType<typeof runJob>>;
  try {
    result = await runJob(op, rigDir, args, options, env);
  } catch (cause) {
    if (cause instanceof PipelineError) {
      throw errorFor(cause.exitCode, cause.problems.join("\n"));
    }
    throw cause;
  }
  if (json) {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (output.emptyMessage !== undefined && result.exitCode === 0 && result.commits === 0) {
    io.stdout.write(`${output.emptyMessage}\n`);
  } else {
    io.stdout.write(formatJobSummary(result));
    const note = result.exitCode === 0 ? await output.afterSuccess?.(rigDir) : undefined;
    if (note !== undefined) {
      io.stdout.write(`${note}\n`);
    }
  }
  if (result.exitCode !== 0) {
    throw errorFor(
      result.exitCode,
      result.stop?.message ??
        `${op.name} ${result.status}; tasks that failed left the rig unchanged`,
    );
  }
}
