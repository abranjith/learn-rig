import {
  type ClaudeCodeAdapterOptions,
  createClaudeCodeAdapter,
} from "../adapters/claude-code/index.js";
import { type AgentAdapter, AgentPreflightError } from "./adapter.js";

/**
 * The one place that maps adapter ids to adapters. A new agent adds a folder under
 * `src/adapters/` and an entry here, nothing else (memory: Architecture).
 */
const ADAPTERS = {
  "claude-code": (options: ClaudeCodeAdapterOptions) => createClaudeCodeAdapter(options),
} as const satisfies Record<string, (options: ClaudeCodeAdapterOptions) => AgentAdapter>;

export type AgentAdapterId = keyof typeof ADAPTERS;
export const KNOWN_AGENT_ADAPTERS = Object.keys(ADAPTERS) as AgentAdapterId[];

/** Creates the adapter for `id`. An unknown id is an `AgentPreflightError` (`agent_missing`). */
export function createAgentAdapter(
  id: string,
  options: ClaudeCodeAdapterOptions = {},
): AgentAdapter {
  if (!Object.hasOwn(ADAPTERS, id)) {
    throw new AgentPreflightError(
      "agent_missing",
      `Unknown agent "${id}". Known agents: ${KNOWN_AGENT_ADAPTERS.join(", ")}.`,
    );
  }
  return ADAPTERS[id as AgentAdapterId](options);
}
