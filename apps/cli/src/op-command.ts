import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { type JobLogEvent, loadRig, validateRig } from "@learn-rig/contract";
import { createFsReader, type SourceRegistry } from "@learn-rig/contract/node";
import {
  type AgentAdapter,
  ANY_PUBLIC_HOST,
  createAgentAdapter,
  createJobIdFactory,
  createLogger,
  createSourceReaders,
  dryRunJob,
  findRepoRoot,
  type GitConsent,
  initRigRepository,
  type JobOptions,
  type JobResult,
  type OpDefinition,
  openWebPage,
  PipelineError,
  previewRigFiles,
  type RunnerEnv,
  runJob,
  type SpendingLimit,
  startPageTool,
  strayFilesMessage,
  toAgentPlatform,
} from "@learn-rig/runner";
import {
  type Config,
  type GitInitSetting,
  gitInitSetting,
  type HomeLayout,
  readConfig,
} from "@learn-rig/store";
import { type Command, Option } from "commander";
import { OpFailedError, PreconditionError, type RigCliError, UsageError } from "./errors.js";
import { askGitConsent, consentSource, resolveGitInit } from "./git-consent.js";
import { homeFor } from "./home.js";
import { type CliIo, readCliVersion } from "./main.js";
import { createProgressPrinter, formatDryRun, formatJobSummary } from "./progress.js";
import { resolveRig } from "./resolve-rig.js";
import { createStatusLine, trackBuild } from "./status-line.js";

/** The common op flags (plan §5), as commander parses them. */
export interface OpFlags {
  readonly json?: boolean;
  readonly dryRun?: boolean;
  readonly model?: string;
  readonly concurrency?: string;
  readonly maxBudgetUsd?: string;
  readonly jobId?: string;
  /** `--git-init` (true) or `--no-git-init` (false); undefined when neither was given. */
  readonly gitInit?: boolean;
}

/**
 * Adds the flags every op command has: `--json` and `--dry-run`; for agent ops also the model,
 * concurrency and budget flags; and a hidden job id flag the server uses (data_model.md `job.id`).
 */
export function addOpOptions(
  cmd: Command,
  options: { readonly agent: boolean; readonly shell?: boolean },
): Command {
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
        "spending limit per task in US dollars (default: the rig's setting, else 0.25 for quiz, 3 for new, revise and research, or 1)",
      );
  } else if (options.shell) {
    // The shell sends a common flag format even for ops that do not invoke an agent.
    cmd.addOption(new Option("--model <model>").hideHelp());
    cmd.addOption(new Option("--concurrency <n>").hideHelp());
    cmd.addOption(new Option("--max-budget-usd <usd>").hideHelp());
  }
  cmd
    .option(
      "--git-init",
      "make a rig that is outside any git repository its own repository first (one commit of its files)",
    )
    .option("--no-git-init", "never make a repository, whatever the git-init setting says");
  cmd.addOption(
    new Option("--job-id <ulid>", "the job id to use (set by learn-rig's own server)").hideHelp(),
  );
  return cmd;
}

export function parseNumber(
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

export function errorFor(exitCode: number, message: string): RigCliError {
  if (exitCode === 2) {
    return new UsageError(message);
  }
  if (exitCode === 3) {
    return new PreconditionError(message);
  }
  return new OpFailedError(message);
}

/** The git variables of the caller's environment, passed on to every git call. */
export function gitEnvOf(env: CliIo["env"]): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => entry[0].startsWith("GIT_") && entry[1] !== undefined,
    ),
  );
}

/** Finds the rig folder an op runs on, when it is not simply the rig argument (`revert`). */
export type RigLocator = (input: {
  readonly jobsDir: string;
  readonly locksDir: string;
  readonly resolve: (arg: string) => Promise<string>;
}) => Promise<string>;

/** Whether the command may ask questions: a terminal, no JSON output and not a shell job. */
export function canPrompt(io: CliIo, flags: OpFlags): boolean {
  return io.prompter !== undefined && flags.json !== true && flags.jobId === undefined;
}

/** True when `dir` exists and is inside a git repository. */
async function insideRepo(dir: string): Promise<boolean> {
  return existsSync(dir) && (await findRepoRoot(dir)) !== null;
}

/**
 * Applies git consent to an existing rig outside any repository (FEAT-005 D3), before the op:
 * with consent the rig must validate, then becomes its own repository with one commit of its
 * files. Without consent nothing happens, and preflight refuses with exit 3. Returns false when
 * the command must stop here (a dry run that described the step).
 */
export async function applyGitConsent(input: {
  readonly io: CliIo;
  readonly rigDir: string;
  readonly flags: OpFlags;
  readonly setting: GitInitSetting;
  readonly gitEnv: Record<string, string>;
  readonly newJobId: () => string;
}): Promise<boolean> {
  const { io, rigDir, flags, setting, gitEnv } = input;
  const say = (line: string) => {
    if (flags.json !== true) {
      io.stdout.write(`${line}\n`);
    }
  };
  if (await insideRepo(rigDir)) {
    if (flags.gitInit === true) {
      say(`note: ${rigDir} is already inside a git repository; --git-init is ignored`);
    }
    return true;
  }
  // Shell jobs have an interactive PTY for this consent question.
  const interactive =
    canPrompt(io, flags) ||
    (io.prompter !== undefined && flags.json !== true && !!io.env.LEARN_RIG_SHELL_JOB);
  let consent = resolveGitInit(flags.gitInit, setting, interactive);
  if (consent === "ask" && io.prompter !== undefined) {
    consent = (await askGitConsent(io.prompter, rigDir)) ? "yes" : "no";
  }
  if (consent !== "yes") {
    return true;
  }
  const loaded = await loadRig(await createFsReader(rigDir));
  const diagnostics = [
    ...loaded.diagnostics,
    ...(loaded.rig === undefined ? [] : validateRig(loaded.rig)),
  ].filter((d) => d.severity === "error");
  if (loaded.rig === undefined || diagnostics.length > 0) {
    const lines = diagnostics
      .slice(0, 10)
      .map((d) => `  ${d.file}${d.line === undefined ? "" : `:${d.line}`} ${d.code}: ${d.message}`);
    throw new UsageError(
      `the rig at ${rigDir} is not valid, so it was not made a git repository; fix it first (see \`rig validate ${rigDir}\`):\n${lines.join("\n")}`,
    );
  }
  if (flags.dryRun === true) {
    const preview = await previewRigFiles(rigDir, { env: gitEnv, tmpDir: tmpdir() });
    say(`would run git init in ${rigDir} and commit ${preview.files.length} files`);
    if (preview.stray.length > 0) {
      throw new UsageError(strayFilesMessage(rigDir, preview.stray));
    }
    say("the op's own dry run needs the repository; run the command without --dry-run");
    return false;
  }
  try {
    const made = await initRigRepository(rigDir, {
      commitExisting: true,
      env: gitEnv,
      jobId: input.newJobId(),
      rigId: loaded.rig.manifest.id,
    });
    say(
      `made ${rigDir} a git repository (${consentSource(flags.gitInit, setting)}); committed ${made.files.length} files`,
    );
  } catch (cause) {
    if (cause instanceof PipelineError) {
      throw errorFor(cause.exitCode, cause.problems.join("\n"));
    }
    throw cause;
  }
  return true;
}

/** The configured agent, or the test's. */
export function agentFor(io: CliIo, config: Config): AgentAdapter {
  return io.services?.adapter ?? createAgentAdapter(config.settings.agent ?? "claude-code");
}

/**
 * The runner environment of a CLI command: the configured agent (or the test's), pino at
 * `RIG_LOG_LEVEL` on stderr, the user's source registry and the home's job folders.
 */
export function createRunnerEnv(input: {
  readonly io: CliIo;
  readonly config: Config;
  readonly layout: { readonly jobs: string; readonly locks: string };
  readonly agent: boolean;
  readonly extraSources?: SourceRegistry | undefined;
  readonly newJobId: () => string;
  readonly gitEnv: Record<string, string>;
  /** An agent the command has checked already; its answer is cached. */
  readonly adapter?: AgentAdapter | undefined;
  /** Where staging folders go (default: the OS temp folder). */
  readonly tmpDir?: string | undefined;
}): RunnerEnv {
  const { io, config } = input;
  const version = readCliVersion();
  return {
    ...(input.agent
      ? {
          adapter: input.adapter ?? agentFor(io, config),
        }
      : {}),
    registry: { ...config.sources, ...input.extraSources },
    jobsDir: input.layout.jobs,
    locksDir: input.layout.locks,
    tmpDir: input.tmpDir ?? tmpdir(),
    logger: createLogger({
      ...(io.env.RIG_LOG_LEVEL === undefined ? {} : { level: io.env.RIG_LOG_LEVEL }),
      destination: { write: (line: string) => void io.stderr.write(line) },
    }),
    clock: io.services?.time?.clock ?? (() => new Date()),
    newJobId: input.newJobId,
    platform: toAgentPlatform(process.platform),
    readers: (setup) =>
      createSourceReaders({
        ...setup,
        userAgent: `learn-rig/${version}`,
        clientVersion: version,
        ...(io.services?.fetch === undefined ? {} : { fetch: io.services.fetch }),
      }),
    pageTool: (setup) =>
      startPageTool({
        ...setup,
        userAgent: `learn-rig/${version}`,
        ...(io.services?.fetch === undefined ? {} : { fetch: io.services.fetch }),
      }),
    openPage: (url, options) =>
      openWebPage(url, {
        domains: ANY_PUBLIC_HOST,
        ...options,
        userAgent: `learn-rig/${version}`,
        ...(io.services?.fetch === undefined ? {} : { fetch: io.services.fetch }),
      }),
    ...io.services?.openWeb,
    signal: io.signal,
    gitEnv: input.gitEnv,
    keepStaging: io.env.RIG_KEEP_STAGING === "1",
  };
}

/** What a command settled before the op runs. */
export interface OpSetup {
  readonly adapter?: AgentAdapter;
  readonly tmpDir?: string;
  /** One limit for everything the command runs. */
  readonly spending?: SpendingLimit;
}

export interface OpOutput {
  readonly setup?: OpSetup;
  /**
   * The git consent the command already settled (`rig new` asks before its interview); the op
   * command then neither asks nor makes a repository itself.
   */
  readonly gitConsent?: GitConsent;
  /** Printed instead of the summary when the job made no commit. */
  readonly emptyMessage?: string;
  /** Runs before the job (or dry run) starts, with the rig folder: to capture what is there. */
  readonly beforeRun?: (rigDir: string) => Promise<void>;
  /**
   * Registry entries the job may use that are not saved yet (`rig new --dry-run`: the sources
   * the interview would add).
   */
  readonly extraSources?: SourceRegistry;
  /** A note printed after a successful job's summary (not with the JSON output). */
  readonly afterSuccess?: (rigDir: string, result: JobResult) => Promise<string | undefined>;
  /** A note after the summary, including when some tasks failed or were cancelled. */
  readonly afterResult?: (rigDir: string, result: JobResult) => Promise<string | undefined>;
  /** Text printed after a dry run's description (not with the JSON output). */
  readonly afterDryRun?: (rigDir: string) => Promise<string | undefined>;
}

/** What a command needs to run one or more jobs on a rig. */
export interface OpRun {
  readonly rigDir: string;
  readonly options: JobOptions;
  readonly env: RunnerEnv;
  readonly layout: HomeLayout;
  readonly json: boolean;
}

/** Runs a job that may be refused before it starts: its problems as text, instead of an error. */
export async function refusable(work: () => Promise<JobResult>): Promise<JobResult | string> {
  try {
    return await work();
  } catch (cause) {
    if (cause instanceof PipelineError) {
      return cause.problems.join("\n");
    }
    throw cause;
  }
}

/** Turns the pipeline's own refusals into the command's exit codes. */
export async function withCliErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (cause) {
    if (cause instanceof PipelineError) {
      throw errorFor(cause.exitCode, cause.problems.join("\n"));
    }
    throw cause;
  }
}

/**
 * Resolves the rig, settles git consent and builds the runner environment, with progress lines
 * unless the output is JSON. Undefined when the command must stop here (a dry run that described
 * making the repository).
 */
export async function prepareOpRun(
  io: CliIo,
  op: { readonly agent: boolean; readonly createsRig?: boolean },
  rig: string | RigLocator,
  flags: OpFlags,
  output: Pick<OpOutput, "gitConsent" | "extraSources" | "setup"> = {},
): Promise<OpRun | undefined> {
  const ctx = await homeFor(io);
  const config = await readConfig(ctx.home.path);
  const rigDir = await withCliErrors(async () =>
    typeof rig === "string"
      ? await resolveRig(rig, io, config)
      : await rig({
          jobsDir: ctx.layout.jobs,
          locksDir: ctx.layout.locks,
          resolve: (arg) => resolveRig(arg, io, config),
        }),
  );
  const gitEnv = gitEnvOf(io.env);
  const newJobId = createJobIdFactory();
  if (op.createsRig !== true && output.gitConsent === undefined) {
    const proceed = await applyGitConsent({
      io,
      rigDir,
      flags,
      setting: gitInitSetting(config),
      gitEnv,
      newJobId,
    });
    if (!proceed) {
      return undefined;
    }
  }
  const json = flags.json === true;
  const line = createStatusLine(io, json);
  const out = line?.io ?? io;
  const print = createProgressPrinter((text) => out.stdout.write(`${text}\n`));
  const track = line && trackBuild(line.status);
  return {
    rigDir,
    json,
    layout: ctx.layout,
    options: {
      ...jobOptionsFrom(flags),
      ...(output.setup?.spending === undefined ? {} : { spending: output.setup.spending }),
      gitConsent:
        output.gitConsent ??
        resolveGitInit(flags.gitInit, gitInitSetting(config), canPrompt(io, flags)),
    },
    env: {
      ...createRunnerEnv({
        io: out,
        config,
        layout: ctx.layout,
        agent: op.agent,
        extraSources: output.extraSources,
        adapter: output.setup?.adapter,
        tmpDir: output.setup?.tmpDir,
        newJobId,
        gitEnv,
      }),
      ...(json
        ? {}
        : {
            onEvent: (event: JobLogEvent) => {
              print(event);
              track?.(event);
            },
            onPlan: (lines: readonly string[]) => out.stdout.write(`${lines.join("\n")}\n`),
          }),
    },
  };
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
  const run = await prepareOpRun(
    io,
    { agent: op.mode === "agent", ...(op.createsRig === true ? { createsRig: true } : {}) },
    rig,
    flags,
    output,
  );
  if (run !== undefined) {
    await runPreparedOp(io, op, run, args, flags, output);
  }
}

/** The second half of `runOpCommand`, for a command that had to look at the course first. */
export async function runPreparedOp<Args>(
  io: CliIo,
  op: OpDefinition<Args>,
  run: OpRun,
  args: unknown,
  flags: OpFlags,
  output: OpOutput = {},
): Promise<void> {
  const { rigDir, options, env, json } = run;

  await output.beforeRun?.(rigDir);
  if (flags.dryRun === true) {
    const result = await dryRunJob(op, rigDir, args, options, env);
    io.stdout.write(json ? `${JSON.stringify(result, null, 2)}\n` : formatDryRun(result));
    const extra = json || result.exitCode !== 0 ? undefined : await output.afterDryRun?.(rigDir);
    if (extra !== undefined && extra !== "") {
      io.stdout.write(extra.endsWith("\n") ? extra : `${extra}\n`);
    }
    if (result.exitCode !== 0) {
      throw errorFor(result.exitCode, "the dry run found problems; a real run would not start");
    }
    return;
  }

  const result = await withCliErrors(() => runJob(op, rigDir, args, options, env));
  if (json) {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (output.emptyMessage !== undefined && result.exitCode === 0 && result.commits === 0) {
    io.stdout.write(`${output.emptyMessage}\n`);
  } else {
    io.stdout.write(formatJobSummary(result));
    const note =
      output.afterResult === undefined
        ? result.exitCode === 0
          ? await output.afterSuccess?.(rigDir, result)
          : undefined
        : await output.afterResult(rigDir, result);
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
