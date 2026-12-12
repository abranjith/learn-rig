import type {
  AgentErrorCode,
  AgentEvent,
  AgentInfo,
  AgentInvocationDescription,
  AgentRunSpec,
} from "./types.js";

/**
 * One coding agent behind the agent-neutral boundary (memory: Architecture). Every content op
 * runs through `run()`.
 */
export interface AgentAdapter {
  /** Stable adapter id, stored on the job row (`job.agent`). */
  readonly id: string;
  /** Finds the agent and checks its version. Cached. Throws `AgentPreflightError`. */
  preflight(): Promise<AgentInfo>;
  /**
   * Runs the agent. Never throws: every failure is an `error` event followed by
   * `done{ok:false}`. `done` is always the last event, exactly once.
   */
  run(spec: AgentRunSpec, signal?: AbortSignal): AsyncIterable<AgentEvent>;
  /** What `run()` would execute, without running it or writing files (the dry run of FEAT-004). */
  describe(spec: AgentRunSpec, info: AgentInfo): AgentInvocationDescription;
}

export type AgentPreflightCode = Extract<AgentErrorCode, "agent_missing" | "agent_unsupported">;

/** Preflight failure; FEAT-004 maps it to exit code 3. The message is shown to the user. */
export class AgentPreflightError extends Error {
  override readonly name = "AgentPreflightError";
  readonly code: AgentPreflightCode;

  constructor(code: AgentPreflightCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** How FEAT-004 treats an error code. */
export interface AgentErrorPolicy {
  /** Worth running again (`usage_limited`: only later, after `resetsAt`). */
  readonly retryable: boolean;
  /** An environment precondition: the job cannot run at all (exit 3). */
  readonly precondition: boolean;
}

/** The error table of the FEAT-003 spec, §2. */
export const AGENT_ERROR_POLICY: Readonly<Record<AgentErrorCode, AgentErrorPolicy>> = {
  agent_missing: { retryable: false, precondition: true },
  agent_unsupported: { retryable: false, precondition: true },
  auth_required: { retryable: false, precondition: true },
  usage_limited: { retryable: true, precondition: false },
  budget_exceeded: { retryable: false, precondition: false },
  max_turns: { retryable: false, precondition: false },
  structured_output_missing: { retryable: true, precondition: false },
  isolation_violation: { retryable: false, precondition: false },
  argv_too_long: { retryable: false, precondition: false },
  invalid_spec: { retryable: false, precondition: false },
  protocol: { retryable: false, precondition: false },
  aborted: { retryable: false, precondition: false },
  timeout: { retryable: true, precondition: false },
  agent_failed: { retryable: true, precondition: false },
};
