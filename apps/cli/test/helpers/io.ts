import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";
import { defaultRegistrars } from "../../src/commands/index.js";
import { type CliIo, type CliServices, run } from "../../src/main.js";
import type { Prompter } from "../../src/prompts.js";

export interface CapturedIo extends CliIo {
  readonly out: () => string;
  readonly err: () => string;
}

const created: string[] = [];
afterAll(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A temporary folder removed after the test file. */
export function tempDir(prefix = "learn-rig-cli-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

export interface IoOptions {
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  /** The OS home folder. Default: a fresh temporary folder, so no test touches the real home. */
  readonly homedir?: string;
  readonly signal?: AbortSignal;
  /** Answers prompts as a terminal user would; absent = not a terminal. */
  readonly prompter?: Prompter;
  /** Replacements for the agent and the network. */
  readonly services?: CliServices;
}

/** An io that captures stdout and stderr and never touches the real home. */
export function captureIo(options: IoOptions = {}): CapturedIo {
  let out = "";
  let err = "";
  return {
    stdout: { write: (chunk: string) => (out += chunk) },
    stderr: { write: (chunk: string) => (err += chunk) },
    env: options.env ?? {},
    cwd: options.cwd ?? process.cwd(),
    homedir: options.homedir ?? tempDir("learn-rig-home-"),
    signal: options.signal ?? new AbortController().signal,
    ...(options.prompter === undefined ? {} : { prompter: options.prompter }),
    ...(options.services === undefined ? {} : { services: options.services }),
    out: () => out,
    err: () => err,
  };
}

export interface CliResult {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** Runs `rig <args>` with the shipped commands. */
export async function rig(args: readonly string[], options: IoOptions = {}): Promise<CliResult> {
  const io = captureIo(options);
  const code = await run(args, io, defaultRegistrars);
  return { code, out: io.out(), err: io.err() };
}
