import type { JobLogEvent } from "@learn-rig/contract";

/**
 * Log events as clients get them. An agent's events can be megabytes, and a page needs only which
 * tool a task uses now, so `tool_call` is kept without its input and the rest is left out.
 */
export function toClientEvent(event: JobLogEvent): JobLogEvent | undefined {
  if (event.type !== "agent_event") return event;
  const { type, seq, id, tool } = event.event;
  return type === "tool_call" ? { ...event, event: { type, seq, id, tool } } : undefined;
}

/** Collects the events of one job, with only the latest tool call of each running task. */
export class CompactLog {
  readonly #events: JobLogEvent[] = [];
  readonly #tools = new Map<string, JobLogEvent>();

  /** Adds an event and returns what a client should hear of it. */
  add(event: JobLogEvent): JobLogEvent | undefined {
    const visible = toClientEvent(event);
    if (visible?.type === "agent_event") this.#tools.set(visible.taskId, visible);
    else if (visible) {
      this.#events.push(visible);
      if (visible.type === "task_end") this.#tools.delete(visible.taskId);
      if (visible.type === "job_end") this.#tools.clear();
    }
    return visible;
  }

  events(): JobLogEvent[] {
    return [...this.#events, ...this.#tools.values()].sort((a, b) => a.seq - b.seq);
  }
}

export function compactEvents(events: Iterable<JobLogEvent>): JobLogEvent[] {
  const log = new CompactLog();
  for (const event of events) log.add(event);
  return log.events();
}
