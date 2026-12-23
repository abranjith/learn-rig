import type { JobLogEvent } from "@learn-rig/contract";
import type { DryRunResult, JobResult } from "@learn-rig/runner";
import { partTitle } from "./build-print.js";

/**
 * The human progress feed for a job (plan §5): one line per thing that happened to a task.
 * `--json` prints the `JobResult` instead.
 */
export function createProgressPrinter(write: (line: string) => void): (event: JobLogEvent) => void {
  const names = new Map<string, string>();
  return (event) => {
    switch (event.type) {
      case "build_plan":
        for (const part of event.parts) names.set(part.id, partTitle(part));
        break;
      case "part_start":
        write(names.get(event.part) ?? event.part);
        break;
      case "build_state":
        if (event.state === "waiting") write(event.message);
        break;
      case "job_start":
        write(
          event.parent === undefined
            ? `${event.op} ${event.opVersion} on ${event.rig.id ?? event.rig.path} (job ${event.jobId})`
            : `${event.op} ${event.opVersion} (job ${event.jobId}, part of ${event.parent})`,
        );
        break;
      case "task_start":
        write(
          event.attempt === 1
            ? `  ${event.taskId}: started`
            : `  ${event.taskId}: attempt ${event.attempt}`,
        );
        break;
      case "gate_result":
        if (!event.ok) {
          write(
            `  ${event.taskId}: gate failed (${event.errors} error${event.errors === 1 ? "" : "s"})`,
          );
        }
        break;
      case "retry":
        write(`  ${event.taskId}: retrying (${event.reason})`);
        break;
      case "commit":
        write(`  ${event.taskId}: committed ${event.sha.slice(0, 7)}`);
        break;
      case "task_end":
        if (event.status === "failed") {
          write(`  ${event.taskId}: failed: ${event.error?.message ?? "unknown error"}`);
        } else if (event.status === "cancelled") {
          write(`  ${event.taskId}: cancelled`);
        } else if (event.status === "skipped") {
          write(`  ${event.taskId}: no changes`);
        }
        break;
      default:
        break;
    }
  };
}

/** The closing lines of a run. */
export function formatJobSummary(result: JobResult): string {
  const failed = result.tasks.filter((task) => task.status === "failed").length;
  const cancelled = result.tasks.filter((task) => task.status === "cancelled").length;
  const parts = [`${result.commits} commit${result.commits === 1 ? "" : "s"}`];
  if (failed > 0) {
    parts.push(`${failed} failed`);
  }
  if (cancelled > 0) {
    parts.push(`${cancelled} cancelled`);
  }
  if (result.costUsd > 0) {
    parts.push(`$${result.costUsd.toFixed(2)}`);
  }
  const lines = [`${result.status}: ${parts.join(", ")} (job ${result.jobId})`];
  if (result.stop !== undefined) {
    lines.push(result.stop.message);
  }
  if (result.commits > 0) {
    lines.push(`Undo it with: rig revert ${result.jobId}`);
  }
  return `${lines.join("\n")}\n`;
}

function quote(arg: string): string {
  return /^[A-Za-z0-9_./:=@%+-]+$/.test(arg) ? arg : JSON.stringify(arg);
}

/** The human form of a dry run. */
export function formatDryRun(result: DryRunResult): string {
  const lines = [
    `dry run: ${result.op} ${result.opVersion} on ${result.rig.id ?? result.rig.path} (job ${result.jobId})`,
  ];
  if (result.agent !== undefined) {
    lines.push(
      result.agent.available
        ? `agent: ${result.agent.adapter} ${result.agent.version}`
        : `agent: ${result.agent.adapter} is not available; the invocation below uses a placeholder`,
    );
  }
  if (result.settings !== undefined) {
    const { concurrency, budgetUsd, model } = result.settings;
    lines.push(
      result.mode === "agent"
        ? `settings: concurrency ${concurrency}, budget $${budgetUsd.toFixed(2)} per task, model ${model ?? "the agent's default"}`
        : `settings: concurrency ${concurrency}`,
    );
  }
  lines.push(`gates: ${result.gates.join(", ")}`);
  for (const task of result.tasks) {
    lines.push(`task ${task.id} (${task.scope})`, `  may write: ${task.mayWrite.join(", ")}`);
    if (task.stagingPath !== undefined) {
      lines.push(`  staging: ${task.stagingPath}`);
    }
    const invocation = task.invocation;
    if (invocation !== undefined) {
      lines.push(
        `  would run: ${[invocation.executable, ...invocation.argv].map(quote).join(" ")}`,
      );
      lines.push(`  in: ${invocation.cwd}`);
      if (invocation.envKeys.length > 0) {
        lines.push(`  env: ${invocation.envKeys.join(", ")}`);
      }
      lines.push(`  stdin: ${invocation.stdin}`);
      for (const [name, content] of Object.entries(invocation.files)) {
        lines.push(
          `  file ${name}:`,
          ...content
            .trimEnd()
            .split("\n")
            .map((line) => `    ${line}`),
        );
      }
    }
  }
  for (const note of result.notes) {
    lines.push(`note: ${note}`);
  }
  if (result.problems.length > 0) {
    lines.push(
      "problems (a real run would stop here):",
      ...result.problems.map((problem) => `  - ${problem}`),
    );
  } else {
    lines.push("no problems: a real run would start");
  }
  return `${lines.join("\n")}\n`;
}
