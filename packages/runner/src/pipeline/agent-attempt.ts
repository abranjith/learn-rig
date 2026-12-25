import type { AgentAdapter } from "../agent/adapter.js";
import { AgentProtocolError, type CollectedRun, collectRun } from "../agent/run.js";
import type { AgentErrorCode, AgentEvent, AgentRunSpec } from "../agent/types.js";
import type { JobLog } from "../job/log.js";

export interface AgentAttemptInput {
  readonly adapter: AgentAdapter;
  readonly spec: AgentRunSpec;
  readonly log: JobLog;
  readonly taskId: string;
  readonly attempt: number;
  /**
   * Keep agent text, structured output, tool arguments and tool results out of the job log
   * (no-tools ops, and ops that ask for it). Which tool was used on what file or address stays.
   */
  readonly redact: boolean;
  readonly signal: AbortSignal;
}

export type AgentAttemptResult =
  | { readonly ok: true; readonly run: CollectedRun; readonly costUsd: number }
  | {
      readonly ok: false;
      readonly code: AgentErrorCode;
      readonly message: string;
      readonly resetsAt?: string;
      /** What happened before the failure. */
      readonly events: readonly AgentEvent[];
      readonly costUsd: number;
    };

/**
 * Runs the agent once: logs each event (redacted when asked), logs usage, and maps a failed run
 * to its error code. Shared by the commit pipeline and the read-only `grade` op (FEAT-012).
 */
export async function runAgentAttempt(input: AgentAttemptInput): Promise<AgentAttemptResult> {
  const { adapter, spec, log, taskId, attempt, redact } = input;
  const seen: AgentEvent[] = [];
  async function* logged(events: AsyncIterable<AgentEvent>): AsyncGenerator<AgentEvent> {
    for await (const event of events) {
      seen.push(event);
      if (event.type === "started") {
        log.write({ type: "agent_started", taskId, attempt, model: event.model });
      } else if (!redact || event.type !== "text") {
        let loggedEvent: AgentEvent = event;
        if (redact && event.type === "structured_output") loggedEvent = { ...event, value: null };
        // A search pattern, a server's arguments or a written file can quote what was read.
        if (redact && event.type === "tool_call") loggedEvent = { ...event, input: null };
        if (redact && event.type === "tool_result") {
          loggedEvent = {
            ...event,
            content: "",
            truncated: event.content.length > 0 || event.truncated === true,
          };
        }
        log.write({ type: "agent_event", taskId, attempt, event: loggedEvent });
      }
      yield event;
    }
  }
  let run: CollectedRun;
  try {
    run = await collectRun(logged(adapter.run(spec, input.signal)));
  } catch (cause) {
    if (cause instanceof AgentProtocolError) {
      return { ok: false, code: "protocol", message: cause.message, events: seen, costUsd: 0 };
    }
    throw cause;
  }
  const usage = run.usage;
  if (usage !== undefined) {
    log.write({
      type: "usage",
      taskId,
      attempt,
      ...(usage.costUsd === undefined ? {} : { costUsd: usage.costUsd }),
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
    });
  }
  const costUsd = usage?.costUsd ?? 0;
  if (!run.ok) {
    const err = run.error;
    return {
      ok: false,
      code: err?.code ?? "agent_failed",
      message: err?.message ?? "the agent run failed",
      ...(err?.resetsAt === undefined ? {} : { resetsAt: err.resetsAt }),
      events: seen,
      costUsd,
    };
  }
  return { ok: true, run, costUsd };
}
