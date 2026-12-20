import { execa } from "execa";

/** Extra environment for git (tests isolate from the user's global config this way). */
export type GitEnv = Readonly<Record<string, string>>;

export interface GitResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  /** True when git could not be started (not installed). */
  readonly missing: boolean;
}

/**
 * A job runs dozens of git commands, so they skip execa's default `windowsHide`: on Windows it
 * gives every git its own hidden console, which costs ~30 ms a call. git shares the caller's
 * console instead, which opens no window, since learn-rig never runs detached on Windows.
 */
const SHARE_CONSOLE = { windowsHide: false } as const;

/** Runs git with an argument array and never throws; the caller reads the exit code. */
export async function runGit(
  cwd: string,
  args: readonly string[],
  options: { readonly env?: GitEnv; readonly input?: string } = {},
): Promise<GitResult> {
  const result = await execa("git", args, {
    cwd,
    reject: false,
    encoding: "utf8",
    stripFinalNewline: false,
    ...SHARE_CONSOLE,
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.input === undefined ? {} : { input: options.input }),
  });
  const code = (result as { code?: string }).code;
  return {
    exitCode: typeof result.exitCode === "number" ? result.exitCode : -1,
    stdout: typeof result.stdout === "string" ? result.stdout : "",
    stderr: typeof result.stderr === "string" ? result.stderr : "",
    missing: code === "ENOENT",
  };
}

/** Runs git and returns stdout as raw bytes (blob contents); never throws. */
export async function runGitBytes(
  cwd: string,
  args: readonly string[],
  options: { readonly env?: GitEnv; readonly input?: string } = {},
): Promise<{ readonly exitCode: number; readonly stdout: Uint8Array; readonly stderr: string }> {
  const result = await execa("git", args, {
    cwd,
    reject: false,
    encoding: "buffer",
    stripFinalNewline: false,
    ...SHARE_CONSOLE,
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.input === undefined ? {} : { input: options.input }),
  });
  return {
    exitCode: typeof result.exitCode === "number" ? result.exitCode : -1,
    stdout: result.stdout instanceof Uint8Array ? result.stdout : new Uint8Array(),
    stderr: result.stderr instanceof Uint8Array ? new TextDecoder().decode(result.stderr) : "",
  };
}

/** A pathspec that git never expands: no globs, no magic (plan §6). */
export function literal(path: string): string {
  return `:(literal)${path}`;
}

/** At most `max` characters of git's stderr, for error messages. */
export function clip(text: string, max = 4096): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}
