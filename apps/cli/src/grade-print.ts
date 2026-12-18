import type { GradeOutcome } from "@learn-rig/contract";
import type { CalibrationReport, GradeDryRun } from "@learn-rig/runner";

/** The one line `rig grade --out` prints (FEAT-012 TASK-004). Never contains answer text. */
export function gradeSummaryLine(scenario: string, round: 1 | 2, outcome: GradeOutcome): string {
  if (!outcome.ok) {
    return `Not graded: ${outcome.error.message}`;
  }
  const { score, maxScore, passPoints, passed } = outcome.result;
  return `Graded ${scenario} round ${round}: ${score}/${maxScore} (pass ${passPoints}): ${passed ? "passed" : "not passed"}`;
}

/** `rig grade --dry-run` for people: what would run, never the prompt itself. */
export function formatGradeDryRun(dry: GradeDryRun): string {
  if (dry.exitCode !== 0) {
    return `${["the grade would not start:", ...dry.problems.map((p) => `  ${p}`)].join("\n")}\n`;
  }
  const lines = [
    `would grade ${dry.scenario?.id} round ${dry.scenario?.round} (${dry.scenario?.contentHash})`,
  ];
  if (dry.agent !== undefined) lines.push(`agent: ${dry.agent.adapter} ${dry.agent.version}`);
  lines.push(`model: ${dry.settings?.model ?? "the agent's default"}`);
  if (dry.settings !== undefined) lines.push(`budget: $${dry.settings.budgetUsd.toFixed(2)}`);
  if (dry.invocation !== undefined) {
    lines.push(`command: ${[dry.invocation.executable, ...dry.invocation.argv].join(" ")}`);
  }
  if (dry.promptChars !== undefined) {
    lines.push(`prompt: ${dry.promptChars} characters on stdin (not shown)`);
  }
  return `${lines.join("\n")}\n`;
}

function pad(text: string, width: number): string {
  return text.length >= width ? text : `${text}${" ".repeat(width - text.length)}`;
}

const yesNo = (value: boolean | undefined) => (value === undefined ? "-" : value ? "yes" : "no");

/**
 * `rig grade --calibrate` for people (FEAT-012 TASK-005): per scenario a table of cases ×
 * dimensions (hand/grader points), then the summary and whether the spread is within target.
 */
export function formatCalibrationReport(report: CalibrationReport): string {
  const lines: string[] = [];
  const scenarios = [...new Set(report.cases.map((c) => c.scenario))];
  for (const scenario of scenarios) {
    const cases = report.cases.filter((c) => c.scenario === scenario);
    const dims = cases[0]?.dimensions.map((d) => d.id) ?? [];
    const caseWidth = Math.max(4, ...cases.map((c) => c.case.length)) + 2;
    const widths = dims.map((id) => Math.max(id.length, 5) + 2);
    lines.push(scenario);
    lines.push(
      `  ${pad("case", caseWidth)}${dims.map((id, i) => pad(id, widths[i] ?? 0)).join("")}pass (hand/grader)`,
    );
    for (const entry of cases) {
      const cells = entry.dimensions.map((d, i) =>
        pad(`${d.hand}/${d.grader ?? "-"}`, widths[i] ?? 0),
      );
      const pass = `${yesNo(entry.handPassed)}/${yesNo(entry.graderPassed)}`;
      const error =
        entry.error === undefined
          ? ""
          : `  not graded (${entry.error.code}): ${entry.error.message}`;
      lines.push(`  ${pad(entry.case, caseWidth)}${cells.join("")}${pass}${error}`);
    }
    lines.push("");
  }
  const o = report.overall;
  lines.push(`Cases graded: ${o.graded} of ${o.graded + o.failed}`);
  lines.push(`Dimensions within ±1 point: ${o.dimensionsWithinOne}/${o.dimensionsTotal}`);
  lines.push(`Property agreement: ${o.propertyAgreement.agreed}/${o.propertyAgreement.total}`);
  lines.push(`Pass agreement: ${o.passAgreement.agreed}/${o.passAgreement.total}`);
  lines.push(`Cost: $${o.costUsd.toFixed(2)}`);
  lines.push(`Within target (±1 point per dimension): ${o.withinTarget ? "yes" : "no"}`);
  return `${lines.join("\n")}\n`;
}
