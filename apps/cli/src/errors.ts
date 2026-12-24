import type { JobProblem } from "@learn-rig/runner";

/** Process exit codes of the `rig` command (plan §5). */
export const EXIT_CODES = {
  ok: 0,
  opFailed: 1,
  usage: 2,
  precondition: 3,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

/** An expected failure the CLI reports with a message and a specific exit code. */
export abstract class RigCliError extends Error {
  abstract readonly exitCode: ExitCode;
  /** Why the job could not start, for the app; it never holds the learner's answers. */
  problem?: JobProblem;
}

/** Names the reason on an error, for the job log of a course created from the app. */
export function withProblem<E extends RigCliError>(error: E, problem: JobProblem): E {
  error.problem = problem;
  return error;
}

/** Bad arguments, an unknown command, or input that fails validation. Exit code 2. */
export class UsageError extends RigCliError {
  override readonly name = "UsageError";
  readonly exitCode = EXIT_CODES.usage;
}

/** An op ran and failed; failed tasks leave the rig unchanged. Exit code 1. */
export class OpFailedError extends RigCliError {
  override readonly name = "OpFailedError";
  readonly exitCode = EXIT_CODES.opFailed;
}

/**
 * A precondition is not met: the rig is locked, not approved, not inside a git repository,
 * needs an unregistered source, or the agent version is unsupported. Exit code 3.
 */
export class PreconditionError extends RigCliError {
  override readonly name = "PreconditionError";
  readonly exitCode = EXIT_CODES.precondition;
}

/** A rig failed validation; the report has already been printed. Exit code 2. */
export class ValidationError extends RigCliError {
  override readonly name = "ValidationError";
  readonly exitCode = EXIT_CODES.usage;
}
