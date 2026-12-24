import {
  initialWorkState,
  type JobLogEvent,
  reduceWork,
  type WorkNow,
  workNow,
} from "@learn-rig/contract";
import type { CliIo } from "./main.js";

const CLEAR = "\r\u001b[2K";

/** One line below the output that is rewritten in place. */
export interface StatusLine {
  /** Shows this text instead of the current one; nothing when undefined. */
  show(text: string | undefined): void;
}

/**
 * The status line of a terminal, and the same `io` with outputs that clear it before anything
 * else is written. Undefined where rewriting a line would only add noise: no terminal, `--json`,
 * or a task of the app, whose saved output it would fill.
 */
export function createStatusLine(
  io: CliIo,
  json: boolean,
): { readonly status: StatusLine; readonly io: CliIo } | undefined {
  const { stdout, stderr, env } = io;
  if (json || stdout.isTTY !== true || env.TERM === "dumb" || env.LEARN_RIG_SHELL_JOB)
    return undefined;
  let shown: string | undefined;
  const show = (text: string | undefined) => {
    // A line that wraps can't be cleared, so it stays inside the width.
    const next = text?.slice(0, Math.max(1, (stdout.columns ?? 80) - 1));
    if (next === shown) return;
    stdout.write(`${shown === undefined ? "" : CLEAR}${next ?? ""}`);
    shown = next;
  };
  const above = (output: { write(chunk: string): unknown }) => ({
    write(chunk: string) {
      show(undefined);
      return output.write(chunk);
    },
  });
  return {
    status: { show },
    io: {
      ...io,
      stdout: { ...above(stdout), isTTY: true, columns: stdout.columns ?? 80 },
      stderr: above(stderr),
    },
  };
}

/** `<topic>/L0: reading docs.example.org` */
export function formatWorkNow({ scope, action, site, others }: WorkNow): string {
  const doing = action === "reading" ? `reading ${site ?? "sources"}` : action;
  return `${scope.replace(/^node:/, "")}: ${doing}${others > 0 ? ` (${others} more)` : ""}`;
}

/** Keeps the status line on what a build is doing now. */
export function trackBuild(status: StatusLine): (event: JobLogEvent) => void {
  let building = false;
  let jobId: string | undefined;
  let work = initialWorkState;
  return (event) => {
    if (event.type === "job_start") {
      if (event.op === "build") building = true;
      // Each job numbers its own events.
      jobId = event.jobId;
      work = initialWorkState;
    }
    if (!building || event.jobId !== jobId) return;
    work = reduceWork(work, event);
    const now = workNow(work);
    status.show(now && `  ${formatWorkNow(now)}`);
  };
}
