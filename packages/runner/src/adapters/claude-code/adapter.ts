import { statSync } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { execa } from "execa";
import { type AgentAdapter, AgentPreflightError } from "../../agent/adapter.js";
import { validateRunSpec } from "../../agent/profile.js";
import {
  type AgentErrorDraft,
  type AgentEvent,
  type AgentInfo,
  type AgentInvocationDescription,
  type AgentPlatform,
  type AgentRunSpec,
  isSameOrInside,
  toAgentPlatform,
} from "../../agent/types.js";
import { CLAUDE_CODE_ADAPTER_ID } from "./constants.js";
import { buildAgentEnv } from "./env.js";
import { type ResolvedExecutable, resolveExecutable } from "./executable.js";
import { buildClaudeInvocation, checkArgvLength, describeInvocation } from "./invocation.js";
import { createLineSplitter, createQueue } from "./line-splitter.js";
import { createClaudeStreamParser, type StreamExit } from "./stream.js";
import { CLAUDE_CODE_SUPPORTED_RANGE, isSupportedVersion, parseClaudeVersion } from "./version.js";

export { CLAUDE_CODE_ADAPTER_ID };

/** How long `claude --version` may take. */
const VERSION_TIMEOUT_MS = 15_000;
/** Grace period between SIGTERM and SIGKILL on POSIX. */
const KILL_GRACE_MS = 5_000;
/** How long to wait for the process to go after it was killed. */
const EXIT_WAIT_MS = 10_000;
/** stderr kept for error details. */
const STDERR_TAIL_CHARS = 4 * 1024;

export interface ClaudeCodeAdapterOptions {
  /** Program name or absolute path. Default `claude`. */
  readonly executable?: string;
  /** Arguments placed before the agent's own (tests run `node fake-claude.mjs` this way). */
  readonly executablePrefixArgs?: readonly string[];
  /** The parent environment, filtered through the allowlist. Default `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Default: the current OS. */
  readonly platform?: NodeJS.Platform;
  /** Receives every raw stdout line before parsing. Only for recording fixtures. */
  readonly onStdoutLine?: (line: string) => void;
}

export interface ClaudeCodeAdapter extends AgentAdapter {
  readonly id: typeof CLAUDE_CODE_ADAPTER_ID;
}

/** State shared by `preflight()` and `run()`. */
interface ClaudeCodeContext {
  readonly executableName: string;
  readonly prefixArgs: readonly string[];
  readonly parentEnv: Readonly<Record<string, string | undefined>>;
  readonly platform: AgentPlatform;
  readonly nodePlatform: NodeJS.Platform;
  readonly onStdoutLine: ((line: string) => void) | undefined;
  resolved?: ResolvedExecutable;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function missing(): AgentPreflightError {
  return new AgentPreflightError(
    "agent_missing",
    "Claude Code was not found on PATH. Install it and log in, then retry.",
  );
}

async function detect(ctx: ClaudeCodeContext): Promise<AgentInfo> {
  const resolved = resolveExecutable(ctx.executableName, ctx.parentEnv, ctx.platform, isFile);
  if (resolved === null) {
    throw missing();
  }
  const result = await execa(resolved.path, [...ctx.prefixArgs, "--version"], {
    env: buildAgentEnv(ctx.parentEnv, ctx.platform),
    extendEnv: false,
    stdin: "ignore",
    timeout: VERSION_TIMEOUT_MS,
    windowsHide: true,
    reject: false,
    encoding: "utf8",
  });
  if ((result as { code?: string }).code === "ENOENT") {
    throw missing();
  }
  const output = typeof result.stdout === "string" ? result.stdout : "";
  const version = result.exitCode === 0 ? parseClaudeVersion(output) : null;
  if (version === null || !isSupportedVersion(version)) {
    const shown = version ?? (output.trim().split(/\r?\n/)[0]?.slice(0, 80) || "(unknown version)");
    throw new AgentPreflightError(
      "agent_unsupported",
      `Claude Code ${shown} is not supported; learn-rig supports ${CLAUDE_CODE_SUPPORTED_RANGE}. ` +
        "Install a supported version. (Developers: widening the range requires a passing `pnpm test:live`.)",
    );
  }
  ctx.resolved = resolved;
  return { adapter: CLAUDE_CODE_ADAPTER_ID, version, executable: resolved.path };
}

/** Events emitted before the stream parser exists (spec or preflight failures). */
function earlyFailure(error: AgentErrorDraft): AgentEvent[] {
  return [
    { ...error, seq: 0 },
    { type: "done", seq: 1, ok: false, durationMs: 0, denials: [] },
  ];
}

const invalid = (message: string): AgentErrorDraft => ({
  type: "error",
  code: "invalid_spec",
  message,
  retryable: false,
});

/**
 * Ends the agent and everything it started (MCP servers are its children): the process group
 * on POSIX (SIGTERM, then SIGKILL), `taskkill /T /F` on Windows.
 */
async function killTree(pid: number, platform: AgentPlatform, exited: Promise<unknown>) {
  if (platform === "win32") {
    const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
    await execa(join(systemRoot, "System32", "taskkill.exe"), ["/pid", String(pid), "/T", "/F"], {
      reject: false,
      windowsHide: true,
      stdin: "ignore",
    });
    return;
  }
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal);
    } catch {
      // The group is already gone.
    }
  };
  signalGroup("SIGTERM");
  const gone = await Promise.race([exited.then(() => true), delay(KILL_GRACE_MS, false)]);
  if (!gone) {
    signalGroup("SIGKILL");
  }
}

type QueueItem =
  | { readonly kind: "lines"; readonly lines: string[] }
  | { readonly kind: "overflow" }
  | { readonly kind: "exit"; readonly exit: StreamExit; readonly spawnError?: string }
  | { readonly kind: "stop"; readonly error: AgentErrorDraft };

async function* runClaude(
  ctx: ClaudeCodeContext,
  preflight: () => Promise<AgentInfo>,
  rawSpec: AgentRunSpec,
  signal: AbortSignal | undefined,
): AsyncGenerator<AgentEvent> {
  const validation = validateRunSpec(rawSpec, ctx.platform);
  if (!validation.ok) {
    yield* earlyFailure(invalid(`invalid run spec: ${validation.problems.join("; ")}`));
    return;
  }
  const spec = validation.spec;
  const workspaceIsDir = await stat(spec.profile.workspace).then(
    (entry) => entry.isDirectory(),
    () => false,
  );
  if (!workspaceIsDir) {
    yield* earlyFailure(invalid("the workspace folder does not exist"));
    return;
  }

  let info: AgentInfo;
  try {
    info = await preflight();
  } catch (error) {
    yield* earlyFailure(
      error instanceof AgentPreflightError
        ? { type: "error", code: error.code, message: error.message, retryable: false }
        : {
            type: "error",
            code: "agent_failed",
            message: `preflight failed: ${String(error)}`,
            retryable: true,
          },
    );
    return;
  }
  if (signal?.aborted) {
    yield* earlyFailure({
      type: "error",
      code: "aborted",
      message: "the run was aborted",
      retryable: false,
    });
    return;
  }

  // The private run folder: outside the workspace, 0700 (mkdtemp's mode on POSIX).
  const runDir = await mkdtemp(join(tmpdir(), "learn-rig-run-"));
  let child: { readonly pid?: number | undefined } | undefined;
  let exited: Promise<unknown> = Promise.resolve();
  let running = false;
  let cleanupError: string | undefined;
  const removeRunDir = async () => {
    try {
      await rm(runDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch (error) {
      cleanupError = String(error);
    }
  };

  try {
    if (isSameOrInside(ctx.platform, runDir, spec.profile.workspace)) {
      yield* earlyFailure(invalid("the workspace contains the OS temp folder"));
      return;
    }
    const built = buildClaudeInvocation(spec, info, runDir, ctx.platform, ctx.parentEnv);
    if (!built.ok) {
      yield* earlyFailure(built.error);
      return;
    }
    const { invocation } = built;
    const argv = [...ctx.prefixArgs, ...invocation.argv];
    const kind = ctx.resolved?.kind ?? "native";
    const tooLong = checkArgvLength(invocation.executable, kind, argv, ctx.platform);
    if (tooLong !== null) {
      yield* earlyFailure(tooLong);
      return;
    }
    for (const [name, text] of Object.entries(invocation.files)) {
      await writeFile(join(runDir, name), text, { encoding: "utf8", mode: 0o600 });
    }

    const parser = createClaudeStreamParser(invocation.expectation);
    const queue = createQueue<QueueItem>();
    const splitter = createLineSplitter();
    let stderrTail = "";

    const subprocess = execa(invocation.executable, argv, {
      cwd: invocation.cwd,
      env: invocation.env,
      extendEnv: false,
      input: invocation.stdin,
      stdout: "pipe",
      stderr: "pipe",
      buffer: false,
      windowsHide: true,
      reject: false,
      detached: ctx.platform !== "win32",
      cleanup: true,
    });
    child = subprocess;
    running = true;
    subprocess.stdout?.setEncoding("utf8");
    subprocess.stderr?.setEncoding("utf8");
    subprocess.stdout?.on("data", (chunk: string) => {
      const lines = splitter.push(chunk);
      if (lines.length > 0) {
        queue.push({ kind: "lines", lines });
      }
      if (splitter.overflow) {
        queue.push({ kind: "overflow" });
      }
    });
    subprocess.stderr?.on("data", (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
    });
    exited = subprocess.then((result) => {
      running = false;
      const rest = splitter.flush();
      if (rest.length > 0) {
        queue.push({ kind: "lines", lines: rest });
      }
      const code = (result as { code?: string }).code;
      queue.push({
        kind: "exit",
        exit: {
          code: result.exitCode ?? null,
          signal: result.signal ?? null,
          stderrTail,
        },
        ...(code === "ENOENT" ? { spawnError: code } : {}),
      });
    });

    const onAbort = () =>
      queue.push({
        kind: "stop",
        error: { type: "error", code: "aborted", message: "the run was aborted", retryable: false },
      });
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer =
      spec.timeoutMs === undefined
        ? undefined
        : setTimeout(
            () =>
              queue.push({
                kind: "stop",
                error: {
                  type: "error",
                  code: "timeout",
                  message: `the run took longer than ${spec.timeoutMs} ms`,
                  retryable: true,
                },
              }),
            spec.timeoutMs,
          );

    let killing = false;
    const stopProcess = () => {
      if (!killing && running && subprocess.pid !== undefined) {
        killing = true;
        void killTree(subprocess.pid, ctx.platform, exited);
      }
    };

    try {
      let exit: StreamExit | undefined;
      while (exit === undefined) {
        const item = await queue.next();
        if (item.kind === "exit") {
          if (item.spawnError === "ENOENT") {
            yield* parser.fail({
              type: "error",
              code: "agent_missing",
              message: "Claude Code could not be started: the executable was not found.",
              retryable: false,
            });
          }
          exit = item.exit;
        } else if (item.kind === "stop") {
          if (running) {
            yield* parser.fail(item.error);
            stopProcess();
          }
        } else if (item.kind === "overflow") {
          if (!parser.stopped) {
            yield* parser.fail({
              type: "error",
              code: "protocol",
              message: "a stream line was longer than 16 MiB",
              retryable: false,
            });
          }
          stopProcess();
        } else if (!parser.stopped) {
          for (const line of item.lines) {
            ctx.onStdoutLine?.(line);
            yield* parser.push(line);
            if (parser.stopped) {
              // Isolation violation or protocol error: kill now and read no more lines.
              stopProcess();
              break;
            }
          }
        }
      }
      await removeRunDir();
      if (cleanupError !== undefined) {
        yield* parser.note("cleanup_failed", { message: cleanupError });
      }
      yield* parser.end(exit);
    } finally {
      signal?.removeEventListener("abort", onAbort);
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  } finally {
    // Reached on every path, including a consumer that stops iterating early.
    if (running && child?.pid !== undefined) {
      await killTree(child.pid, ctx.platform, exited);
      await Promise.race([exited, delay(EXIT_WAIT_MS)]);
    }
    await removeRunDir();
  }
}

/** The Claude Code adapter: `claude` headless, behind the agent-neutral boundary. */
export function createClaudeCodeAdapter(options: ClaudeCodeAdapterOptions = {}): ClaudeCodeAdapter {
  const nodePlatform = options.platform ?? process.platform;
  const ctx: ClaudeCodeContext = {
    executableName: options.executable ?? "claude",
    prefixArgs: options.executablePrefixArgs ?? [],
    parentEnv: options.env ?? process.env,
    platform: toAgentPlatform(nodePlatform),
    nodePlatform,
    onStdoutLine: options.onStdoutLine,
  };
  let cached: Promise<AgentInfo> | undefined;

  function preflight(): Promise<AgentInfo> {
    if (cached === undefined) {
      cached = detect(ctx);
      // A failed preflight is not cached: the user may install or update and retry.
      cached.catch(() => {
        cached = undefined;
      });
    }
    return cached;
  }

  return {
    id: CLAUDE_CODE_ADAPTER_ID,
    preflight,
    run(spec: AgentRunSpec, signal?: AbortSignal): AsyncIterable<AgentEvent> {
      return runClaude(ctx, preflight, spec, signal);
    },
    describe(spec: AgentRunSpec, info: AgentInfo): AgentInvocationDescription {
      const validation = validateRunSpec(spec, ctx.platform, "describe");
      if (!validation.ok) {
        throw new Error(`invalid run spec: ${validation.problems.join("; ")}`);
      }
      return describeInvocation(validation.spec, info, ctx.platform, ctx.parentEnv);
    },
  };
}
