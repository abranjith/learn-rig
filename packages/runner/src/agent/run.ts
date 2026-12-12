import { type AgentEvent, agentEventSchema } from "./types.js";

/** An event stream broke the sequence rules: an adapter bug, never a content problem. */
export class AgentProtocolError extends Error {
  override readonly name = "AgentProtocolError";
}

export type AgentErrorEvent = Extract<AgentEvent, { type: "error" }>;
export type AgentUsageEvent = Extract<AgentEvent, { type: "usage" }>;
export type AgentDoneEvent = Extract<AgentEvent, { type: "done" }>;

export interface CollectedRun {
  readonly events: readonly AgentEvent[];
  readonly ok: boolean;
  readonly done: AgentDoneEvent;
  /** Present when the run produced structured output. */
  readonly structuredOutput?: { readonly value: unknown };
  /** The last usage event. */
  readonly usage?: AgentUsageEvent;
  /** The first error event. */
  readonly error?: AgentErrorEvent;
}

/**
 * Checks one event against the sequence rules, given the events before it. Shared by
 * `collectRun` and adapters' own tests.
 */
function checkNext(state: SequenceState, event: AgentEvent): void {
  const parsed = agentEventSchema.safeParse(event);
  if (!parsed.success) {
    throw new AgentProtocolError(
      `event ${state.count} (${String((event as { type?: unknown }).type)}) has a wrong shape: ${parsed.error.issues[0]?.message ?? "invalid"}`,
    );
  }
  if (state.done) {
    throw new AgentProtocolError(`event ${state.count} (${event.type}) came after done`);
  }
  if (event.seq <= state.lastSeq) {
    throw new AgentProtocolError(
      `event ${state.count} has seq ${event.seq}, not greater than ${state.lastSeq}`,
    );
  }
  state.lastSeq = event.seq;
  state.count += 1;
  switch (event.type) {
    case "tool_call":
      if (state.toolCalls.has(event.id)) {
        throw new AgentProtocolError(`tool_call id \`${event.id}\` is repeated`);
      }
      state.toolCalls.add(event.id);
      break;
    case "tool_result":
      if (!state.toolCalls.has(event.id)) {
        throw new AgentProtocolError(`tool_result for unknown tool_call id \`${event.id}\``);
      }
      break;
    case "structured_output":
      if (state.structuredOutput) {
        throw new AgentProtocolError("more than one structured_output event");
      }
      state.structuredOutput = true;
      break;
    case "error":
      state.errored = true;
      break;
    case "done":
      if (event.ok && state.errored) {
        throw new AgentProtocolError("done is ok although an error event was emitted");
      }
      state.done = true;
      break;
    default:
      break;
  }
}

interface SequenceState {
  count: number;
  lastSeq: number;
  done: boolean;
  errored: boolean;
  structuredOutput: boolean;
  toolCalls: Set<string>;
}

/**
 * Gathers a run's events and checks the sequence rules: each event matches its schema, `seq`
 * increases, exactly one `done` comes last, `done.ok` is false after an `error`, each
 * `tool_result` answers an earlier `tool_call`, and at most one `structured_output`.
 * Throws `AgentProtocolError` when a rule is broken.
 */
export async function collectRun(iterable: AsyncIterable<AgentEvent>): Promise<CollectedRun> {
  const state: SequenceState = {
    count: 0,
    lastSeq: -1,
    done: false,
    errored: false,
    structuredOutput: false,
    toolCalls: new Set(),
  };
  const events: AgentEvent[] = [];
  for await (const event of iterable) {
    checkNext(state, event);
    events.push(event);
  }
  const done = events.at(-1);
  if (done?.type !== "done") {
    throw new AgentProtocolError("the stream ended without a done event");
  }
  let structuredOutput: { value: unknown } | undefined;
  let usage: AgentUsageEvent | undefined;
  let error: AgentErrorEvent | undefined;
  for (const event of events) {
    if (event.type === "structured_output") {
      structuredOutput = { value: event.value };
    } else if (event.type === "usage") {
      usage = event;
    } else if (event.type === "error" && error === undefined) {
      error = event;
    }
  }
  return {
    events,
    ok: done.ok,
    done,
    ...(structuredOutput === undefined ? {} : { structuredOutput }),
    ...(usage === undefined ? {} : { usage }),
    ...(error === undefined ? {} : { error }),
  };
}

/** Collects a synchronous list (for parser tests). */
export function collectEvents(events: readonly AgentEvent[]): Promise<CollectedRun> {
  return collectRun(
    (async function* () {
      yield* events;
    })(),
  );
}
