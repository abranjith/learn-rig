import { join } from "node:path";
import { ulidSchema } from "@learn-rig/contract";
import type { AgentInfo, AgentInvocationDescription } from "../agent/types.js";
import type { OpDefinition, TaskPlan } from "../ops/types.js";
import { buildSandboxProfile } from "../profile/build-profile.js";
import { loadSkill } from "../skills/load.js";
import {
  type ExitCode,
  type JobOptions,
  PipelineError,
  type PipelineProblem,
  type RunnerEnv,
} from "./context.js";
import { checkPlan, createOpContext, jobSettings } from "./job.js";
import { preflight } from "./preflight.js";
import { buildRunSpec } from "./task.js";

export interface DryRunTask {
  readonly id: string;
  readonly scope: string;
  /** Paths the task may write (globs). */
  readonly mayWrite: readonly string[];
  /** Where the staging folder would be (the suffix is random in a real run). */
  readonly stagingPath?: string;
  /** What would run for the first attempt (agent ops). */
  readonly invocation?: AgentInvocationDescription;
}

/** What a run would do, without doing any of it. */
export interface DryRunResult {
  readonly jobId: string;
  readonly op: string;
  readonly opVersion: string;
  readonly mode: "agent" | "deterministic";
  readonly rig: { readonly uuid?: string; readonly id?: string; readonly path: string };
  /** The exit code a real run's preflight would give (0 when it would start). */
  readonly exitCode: ExitCode;
  readonly problems: readonly string[];
  readonly agent?: {
    readonly available: boolean;
    readonly adapter: string;
    readonly version: string;
  };
  readonly settings?: {
    readonly concurrency: number;
    readonly budgetUsd: number;
    readonly model?: string;
  };
  readonly gates: readonly string[];
  readonly tasks: readonly DryRunTask[];
  /** Op-specific lines (deterministic ops). */
  readonly notes: readonly string[];
}

function mayWrite(op: OpDefinition<unknown>, task: TaskPlan): string[] {
  const out =
    op.writesAnyNode === true ? ["nodes/*/**"] : task.nodes.map((node) => `nodes/${node}/**`);
  out.push("rig.yaml", "curriculum.yaml", "proposals/*.md");
  if (op.writesRootFiles === true) {
    out.push("README.md", "LICENSE", ".gitignore");
  }
  return out;
}

function gateNames(op: OpDefinition<unknown>): string[] {
  return [
    "rig loader",
    "contract gates",
    ...(op.idStability === false ? [] : ["id stability against HEAD"]),
    ...(op.mode === "agent" ? ["citations against the sources recorded in the task"] : []),
    ...(op.gates === undefined ? [] : [`${op.name} gates`]),
  ];
}

/**
 * The dry run (plan §5, the dry-run flag): preflight (every problem, not just the first), the planned
 * tasks, the agent invocation each would start with, the paths each may write and the gates
 * that would run. Takes no lock, creates no staging folder, writes no job log and no file.
 */
export async function dryRunJob<Args>(
  op: OpDefinition<Args>,
  rigDir: string,
  rawArgs: unknown,
  options: JobOptions,
  env: RunnerEnv,
): Promise<DryRunResult> {
  const problems: PipelineProblem[] = [];
  if (options.jobId !== undefined && !ulidSchema.safeParse(options.jobId).success) {
    problems.push({
      exitCode: 2,
      message: `${options.jobId} is not a valid job id (a 26-character ULID)`,
    });
  }
  const jobId =
    options.jobId !== undefined && problems.length === 0 ? options.jobId : env.newJobId();
  const pre = await preflight(op, rigDir, rawArgs, env);
  problems.push(...pre.problems);
  const rig = pre.rig;

  let settings: DryRunResult["settings"];
  try {
    settings = jobSettings(op, rig?.manifest.ops, options);
  } catch (cause) {
    if (!(cause instanceof PipelineError)) {
      throw cause;
    }
    problems.push(...cause.problems.map((message) => ({ exitCode: 2 as const, message })));
  }

  const notes: string[] = [];
  const tasks: DryRunTask[] = [];
  const placeholder: AgentInfo = {
    adapter: env.adapter?.id ?? "none",
    version: "unknown",
    executable: "(the agent was not found)",
  };
  const info = pre.agent ?? placeholder;
  if (pre.args !== undefined && pre.repo !== undefined && pre.head !== undefined) {
    const ctx = createOpContext({
      args: pre.args,
      jobId,
      rigDir,
      repo: pre.repo,
      head: pre.head,
      rig,
      headReader: pre.headReader,
      agent: op.mode === "agent" ? info : undefined,
      model: settings?.model,
      env,
    });
    let planned: readonly TaskPlan[] = [];
    try {
      planned = await op.planTasks(ctx);
      checkPlan(planned);
    } catch (cause) {
      notes.push(`the op could not plan its tasks: ${(cause as Error).message}`);
      planned = [];
    }
    let instructions: string | undefined;
    if (op.mode === "agent") {
      try {
        instructions = (await loadSkill(op.skill, op.version, env.skillsDir)).instructions;
      } catch (cause) {
        notes.push(`the op's skill could not be loaded: ${(cause as Error).message}`);
      }
    }
    for (const task of planned) {
      const entry: { -readonly [K in keyof DryRunTask]: DryRunTask[K] } = {
        id: task.id,
        scope: task.scope,
        mayWrite: mayWrite(op as OpDefinition<unknown>, task),
      };
      if (op.mode === "agent" && rig !== undefined && env.adapter !== undefined) {
        const stagingPath = join(env.tmpDir, `learn-rig-${jobId}-${task.id}-XXXXXX`);
        entry.stagingPath = stagingPath;
        const built = buildSandboxProfile(
          op.capabilities,
          rig.manifest.sourcePolicy,
          env.registry,
          stagingPath,
          env.platform,
        );
        if ("profile" in built) {
          const staged = await op.stage(ctx, task);
          const spec = buildRunSpec(op, ctx, {
            prompt: staged.prompt,
            instructions,
            profile: built.profile,
            budgetUsd: settings?.budgetUsd ?? 1,
            timeoutMs: env.agentTimeoutMs,
          });
          entry.invocation = env.adapter.describe(spec, info);
        }
      }
      tasks.push(entry);
    }
    if (op.describeDryRun !== undefined) {
      notes.push(...(await op.describeDryRun(ctx, planned)));
    }
  }

  return {
    jobId,
    op: op.name,
    opVersion: op.version,
    mode: op.mode,
    rig: {
      ...(rig === undefined ? {} : { uuid: rig.manifest.uuid, id: rig.manifest.id }),
      path: rigDir,
    },
    exitCode: problems.length === 0 ? 0 : PipelineError.from(problems).exitCode,
    problems: problems.map((problem) => problem.message),
    ...(op.mode === "agent"
      ? {
          agent: {
            available: pre.agent !== undefined,
            adapter: info.adapter,
            version: info.version,
          },
        }
      : {}),
    ...(settings === undefined ? {} : { settings }),
    gates: gateNames(op as OpDefinition<unknown>),
    tasks,
    notes,
  };
}
