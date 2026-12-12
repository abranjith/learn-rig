import type { AgentEvent } from "../src/agent/types.js";

/**
 * A path-free summary of an event stream, kept next to each recorded fixture as
 * `<scenario>.expected.json`. The replay test parses the sanitized fixture and compares.
 */
export type EventSummary = Record<string, unknown>;

export function summarizeEvents(events: readonly AgentEvent[]): EventSummary[] {
  return events.map((event) => {
    switch (event.type) {
      case "error":
        return { type: event.type, code: event.code, retryable: event.retryable };
      case "agent_specific":
        return { type: event.type, kind: event.kind };
      case "tool_call":
        return {
          type: event.type,
          tool:
            event.tool.kind === "mcp"
              ? { kind: "mcp", server: event.tool.server, tool: event.tool.tool }
              : event.tool.kind === "other"
                ? { kind: "other", name: event.tool.name }
                : { kind: event.tool.kind },
        };
      case "tool_result":
        return { type: event.type, denied: event.denied, isError: event.isError };
      case "done":
        return { type: event.type, ok: event.ok, denials: event.denials.length };
      default:
        return { type: event.type };
    }
  });
}
