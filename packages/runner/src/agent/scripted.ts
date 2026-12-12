import { setImmediate as nextTick } from "node:timers/promises";
import type { AgentAdapter } from "./adapter.js";
import { validateRunSpec } from "./profile.js";
import {
  type AgentEvent,
  type AgentEventDraft,
  type AgentInfo,
  type AgentInvocationDescription,
  type AgentPlatform,
  type AgentRunSpec,
  toAgentPlatform,
} from "./types.js";

export type AgentScript = readonly AgentEventDraft[] | ((spec: AgentRunSpec) => AgentEventDraft[]);

export interface ScriptedAdapterOptions {
  readonly id?: string;
  readonly info?: AgentInfo;
  readonly script: AgentScript;
  /** Thrown by `preflight()` instead of returning `info`. */
  readonly preflightError?: Error;
  /** Path rules for spec validation. Default: the current OS. */
  readonly platform?: AgentPlatform;
}

export interface ScriptedAdapter extends AgentAdapter {
  /** Every spec passed to `run()`, in order. */
  readonly calls: AgentRunSpec[];
}

/**
 * A fake adapter for runner tests (FEAT-004): it replays a script, assigns `seq`, appends a
 * `done` when the script has none, stops with `aborted` when the signal fires, and records the
 * specs it received. Events after a scripted `done` are dropped.
 */
export function createScriptedAdapter(options: ScriptedAdapterOptions): ScriptedAdapter {
  const id = options.id ?? "scripted";
  const info: AgentInfo = options.info ?? { adapter: id, version: "0.0.0", executable: id };
  const platform = options.platform ?? toAgentPlatform(process.platform);
  const calls: AgentRunSpec[] = [];

  async function* run(spec: AgentRunSpec, signal?: AbortSignal): AsyncGenerator<AgentEvent> {
    let seq = 0;
    const emit = (draft: AgentEventDraft): AgentEvent => ({ ...draft, seq: seq++ }) as AgentEvent;
    const validation = validateRunSpec(spec, platform);
    if (!validation.ok) {
      yield emit({
        type: "error",
        code: "invalid_spec",
        message: `invalid run spec: ${validation.problems.join("; ")}`,
        retryable: false,
      });
      yield emit({ type: "done", ok: false, durationMs: 0, denials: [] });
      return;
    }
    calls.push(validation.spec);
    const script =
      typeof options.script === "function" ? options.script(validation.spec) : options.script;
    let errored = false;
    for (const draft of script) {
      await nextTick();
      if (signal?.aborted) {
        yield emit({
          type: "error",
          code: "aborted",
          message: "the run was aborted",
          retryable: false,
        });
        yield emit({ type: "done", ok: false, durationMs: 0, denials: [] });
        return;
      }
      if (draft.type === "error") {
        errored = true;
      }
      yield emit(draft);
      if (draft.type === "done") {
        return;
      }
    }
    yield emit({ type: "done", ok: !errored, durationMs: 0, denials: [] });
  }

  return {
    id,
    calls,
    preflight() {
      return options.preflightError === undefined
        ? Promise.resolve(info)
        : Promise.reject(options.preflightError);
    },
    run,
    describe(spec): AgentInvocationDescription {
      return {
        adapter: id,
        executable: info.executable,
        argv: [],
        cwd: spec.profile.workspace,
        envKeys: [],
        files: {},
        stdin: `<stdin: ${Buffer.byteLength(spec.prompt, "utf8")} bytes>`,
      };
    },
  };
}
