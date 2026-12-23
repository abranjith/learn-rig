import { chmodSync, closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import {
  JOB_LOG_TOOL_RESULT_CHARS,
  JOB_LOG_VERSION,
  type JobLogEvent,
  jobLogEventSchema,
  parseJobLog,
} from "@learn-rig/contract";
import type { AgentEvent, DistributiveOmit } from "../agent/types.js";
import type { Clock } from "./ids.js";
import type { Logger } from "./logger.js";

type Draft = DistributiveOmit<JobLogEvent, "v" | "jobId" | "at" | "seq">;

/**
 * What the pipeline writes. `agent_event` takes the agent-neutral `AgentEvent`, never an
 * `AgentRunSpec`, so prompts, skill text and MCP secrets cannot reach the log by type.
 */
export type JobLogDraft =
  | Exclude<Draft, { type: "agent_event" }>
  | {
      readonly type: "agent_event";
      readonly taskId: string;
      readonly attempt: number;
      readonly event: AgentEvent;
    };

export interface JobLog {
  readonly path: string;
  /** Appends one event (with `v`, `jobId`, `at` and `seq` filled in) and returns it. */
  write(draft: JobLogDraft): JobLogEvent | undefined;
  close(): void;
}

export interface JobLogOptions {
  readonly clock?: Clock;
  readonly logger?: Logger;
  /** Throw on an invalid event instead of dropping it (tests). */
  readonly strict?: boolean;
  /** POSIX permissions are applied unless this is win32. */
  readonly platform?: NodeJS.Platform;
}

/** An invalid event in strict mode. */
export class JobLogError extends Error {
  override readonly name = "JobLogError";
}

function trimAgentEvent(event: AgentEvent): AgentEvent {
  if (event.type === "tool_result" && event.content.length > JOB_LOG_TOOL_RESULT_CHARS) {
    return {
      ...event,
      content: event.content.slice(0, JOB_LOG_TOOL_RESULT_CHARS),
      truncated: true,
    };
  }
  return event;
}

/** The job log file of a job. */
export function jobLogPath(jobsDir: string, jobId: string): string {
  return join(jobsDir, `${jobId}.jsonl`);
}

/**
 * Opens `<jobsDir>/<jobId>.jsonl` for appending (0600 on POSIX). Each event is written straight
 * to the file as one line, so a crash loses at most the line being written.
 */
export function createJobLog(jobsDir: string, jobId: string, options: JobLogOptions = {}): JobLog {
  const clock = options.clock ?? Date.now;
  const path = jobLogPath(jobsDir, jobId);
  mkdirSync(jobsDir, { recursive: true });
  const fd = openSync(path, "a", 0o600);
  if ((options.platform ?? process.platform) !== "win32") {
    chmodSync(path, 0o600);
  }
  let seq = 0;
  let closed = false;
  return {
    path,
    write(draft) {
      if (closed) {
        throw new JobLogError(`the job log ${path} is closed`);
      }
      const candidate = {
        ...(draft.type === "agent_event"
          ? { ...draft, event: trimAgentEvent(draft.event) }
          : draft),
        v: JOB_LOG_VERSION,
        jobId,
        at: new Date(clock()).toISOString(),
        seq,
      };
      const parsed = jobLogEventSchema.safeParse(candidate);
      if (!parsed.success) {
        const problem = parsed.error.issues[0];
        const message = `invalid ${draft.type} event: ${problem?.path.join(".") ?? ""} ${problem?.message ?? ""}`;
        if (options.strict === true) {
          throw new JobLogError(message);
        }
        options.logger?.error({ jobId, type: draft.type }, message);
        return undefined;
      }
      writeSync(fd, `${JSON.stringify(parsed.data)}\n`);
      seq += 1;
      return parsed.data;
    },
    close() {
      if (!closed) {
        closed = true;
        closeSync(fd);
      }
    },
  };
}

/** The first line of a job log as an event, without reading a long log. */
export async function firstEvent(path: string): Promise<JobLogEvent | undefined> {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(64 * 1024), 0, 64 * 1024, 0);
    const line = buffer.toString("utf8", 0, bytesRead).split("\n", 1)[0] ?? "";
    return parseJobLog(`${line}\n`).events[0];
  } finally {
    await file.close();
  }
}
