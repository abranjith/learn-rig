import { readFileSync } from "node:fs";
import { CONTRACT_VERSION, ulidSchema } from "@learn-rig/contract";
import type { AgentAdapter, BuildEnv, RunnerEnv } from "@learn-rig/runner";
import { ENCODED_REVISE_ARGV, type PtyFactory } from "@learn-rig/server";
import { HomeError } from "@learn-rig/store";
import { Command, CommanderError } from "commander";
import { z } from "zod";
import { EXIT_CODES, RigCliError } from "./errors.js";
import { homeFor } from "./home.js";
import type { Prompter } from "./prompts.js";

export { defaultRegistrars } from "./commands/index.js";
export {
  EXIT_CODES,
  OpFailedError,
  PreconditionError,
  RigCliError,
  UsageError,
  ValidationError,
} from "./errors.js";

/** Where the CLI writes output. Injected so tests never touch the real process streams. */
export interface CliIo {
  readonly stdout: {
    readonly isTTY?: boolean;
    /** The width of the terminal. */
    readonly columns?: number;
    write(chunk: string): unknown;
  };
  readonly stderr: { write(chunk: string): unknown };
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Folder that relative paths on the command line are resolved against. */
  readonly cwd: string;
  /** The OS home folder; the learn-rig home defaults to `<homedir>/learn-rig`. */
  readonly homedir: string;
  /** Aborted on the first Ctrl+C (SIGINT) or SIGTERM: running ops stop cleanly. */
  readonly signal: AbortSignal;
  /** Asks the user questions; present only when stdin is a terminal (FEAT-005). */
  readonly prompter?: Prompter;
  /** Replacements for outside services, injected by tests only. */
  readonly services?: CliServices;
}

/** Outside services a test may replace: the agent and the network. */
export interface CliServices {
  readonly adapter?: AgentAdapter;
  readonly fetch?: typeof fetch;
  /** The two ways a research run reads the open web. */
  readonly openWeb?: Pick<RunnerEnv, "pageTool" | "openPage">;
  readonly openBrowser?: (url: string) => Promise<unknown>;
  readonly pty?: PtyFactory;
  /** Lets a build wait without real time passing. */
  readonly time?: Pick<BuildEnv, "sleep" | "clock">;
}

/** Adds commands to the program. Later features register their commands through this. */
export type CommandRegistrar = (program: Command, io: CliIo) => void;

const manifestSchema = z.object({ version: z.string().min(1) });

/** Reads this package's version; works from both `src/` and the built `dist/`. */
export function readCliVersion(): string {
  const text = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  return manifestSchema.parse(JSON.parse(text)).version;
}

/** The text `rig --version` prints. */
export function versionText(cliVersion: string): string {
  return `rig ${cliVersion} (contract ${CONTRACT_VERSION})`;
}

export function buildProgram(io: CliIo, registrars: readonly CommandRegistrar[]): Command {
  const program = new Command()
    .name("rig")
    .description("Create, maintain and serve learning rigs.")
    .version(versionText(readCliVersion()), "-v, --version", "print the rig and contract versions")
    .helpOption("-h, --help", "show help")
    .configureOutput({
      writeOut: (chunk) => io.stdout.write(chunk),
      writeErr: (chunk) => io.stderr.write(chunk),
    })
    .exitOverride()
    // `rig plan` and `rig plan edit` share flags such as --json: each belongs to the command before it.
    .enablePositionalOptions()
    .allowExcessArguments(false)
    // These commands can inspect a rig before a learn-rig home exists.
    .hook("preAction", async (_program, command) => {
      if (
        command.name() === "status" ||
        (command.name() === "refresh" && command.opts().checkOnly === true)
      )
        return;
      await homeFor(io);
    });
  for (const register of registrars) {
    register(program, io);
  }
  if (program.commands.length === 0) {
    // With no commands registered, commander would silently accept stray operands.
    program.action(() => {
      program.help();
    });
  }
  return program;
}

function isDebug(io: CliIo): boolean {
  return io.env.RIG_DEBUG === "1";
}

/** Translates any error into a message on stderr and an exit code. The only place that does so. */
function handleError(error: unknown, io: CliIo): number {
  if (error instanceof CommanderError) {
    // Commander has already written its own message (or the help/version text).
    return error.exitCode === 0 ? EXIT_CODES.ok : EXIT_CODES.usage;
  }
  if (error instanceof HomeError) {
    io.stderr.write(`rig: ${error.message}\n`);
    return error.kind === "precondition" ? EXIT_CODES.precondition : EXIT_CODES.usage;
  }
  if (error instanceof RigCliError) {
    io.stderr.write(`rig: ${error.message}\n`);
    if (isDebug(io) && error.cause !== undefined) {
      io.stderr.write(
        `cause: ${String(error.cause instanceof Error ? error.cause.stack : error.cause)}\n`,
      );
    }
    return error.exitCode;
  }
  const message = error instanceof Error ? error.message : String(error);
  io.stderr.write(`rig: internal error: ${message}\n`);
  if (isDebug(io) && error instanceof Error && error.stack !== undefined) {
    io.stderr.write(`${error.stack}\n`);
  } else {
    io.stderr.write("Set RIG_DEBUG=1 to see the stack trace.\n");
  }
  return EXIT_CODES.opFailed;
}

/**
 * Runs the `rig` command with the given arguments (without the node and script paths)
 * and returns the process exit code. Never calls `process.exit`.
 */
export async function run(
  argv: readonly string[],
  io: CliIo,
  registrars: readonly CommandRegistrar[] = [],
): Promise<number> {
  try {
    // A bare `rig` shows help (exit 0) rather than commander's missing-command error.
    const args = argv.length === 0 ? ["--help"] : shellJobArgs(argv, io.env.LEARN_RIG_SHELL_JOB);
    await buildProgram(io, registrars).parseAsync(args, { from: "user" });
    return EXIT_CODES.ok;
  } catch (error) {
    return handleError(error, io);
  }
}

/** The server appends its own id after the note. Move only that token before Commander's '--'. */
export function shellJobArgs(argv: readonly string[], shellJob: string | undefined): string[] {
  const args = [...argv];
  const separator = args.indexOf("--");
  const last = args.at(-1);
  if (
    (shellJob === "1" || shellJob === ENCODED_REVISE_ARGV) &&
    args[0] === "revise" &&
    separator >= 0 &&
    last?.startsWith("--job-id=") &&
    args.length === separator + 3 &&
    ulidSchema.safeParse(last.slice("--job-id=".length)).success
  ) {
    if (shellJob === ENCODED_REVISE_ARGV) {
      args[separator + 1] = Buffer.from(args[separator + 1] ?? "", "base64url").toString("utf8");
    }
    args.pop();
    args.splice(separator, 0, last);
  }
  return args;
}
