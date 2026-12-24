import type { lessonRequests, SiteRequestView } from "@learn-rig/contract";
import {
  type Cell,
  DEFAULT_SCENARIOS,
  type PhaseState,
  type RigCoverage,
  type Unwritten,
} from "@learn-rig/contract";
import type { FlagResult } from "./flags.js";
import { plain as clean } from "./plan-print.js";

export interface StatusReport {
  siteRequests: SiteRequestView[];
  /** What the latest `rig build` couldn't write and is still missing. */
  unwritten: Unwritten[];
  rig: { id: string; uuid: string; title: string; path: string };
  coverage: RigCoverage;
  phases: PhaseState[];
  next: string | null;
  flags: FlagResult;
  diagnostics: { errors: number; warnings: number };
}

const phaseSymbols = {
  done: ["[x]", "✓"],
  partial: ["[~]", "◐"],
  pending: ["[ ]", "○"],
  waiting: ["[ ]", "⧗"],
  unsupported: ["[!]", "✗"],
} as const;

function matrix(coverage: RigCoverage, plain: boolean): string[] {
  const cells: Record<Cell, string> = {
    none: plain ? "-" : "·",
    draft: "d",
    reviewed: "R",
    "n/a": "",
  };
  const header = [
    "node",
    ...coverage.levels.map(({ id }) => id),
    ...coverage.bridges.map(({ id }) => id),
  ];
  const optional = coverage.citations === "optional";
  header.push("cards", "scenarios");
  if (optional) header.push("uncited");
  const output: string[] = [];
  for (const track of coverage.tracks) {
    const rows = track.nodes.map((node) => {
      const marker =
        node.role === "overview"
          ? plain
            ? " [overview]"
            : " ◇"
          : node.role === "boss"
            ? plain
              ? " [boss]"
              : " ♛"
            : "";
      return [
        node.id + marker,
        ...coverage.levels.map(({ id }) => cells[node.levels[id] ?? "n/a"]),
        ...coverage.bridges.map(({ id }) => cells[node.bridges[id] ?? "n/a"]),
        node.cards?.rows ? `${node.cards.carded}/${node.cards.rows}` : "",
        node.scenarios === undefined ? "" : `${node.scenarios}/${DEFAULT_SCENARIOS}`,
        ...(optional ? [String(node.uncitedBeats)] : []),
      ];
    });
    const widths = header.map((label, index) =>
      rows.reduce((width, row) => Math.max(width, row[index]?.length ?? 0), label.length),
    );
    output.push(`${track.title} (${track.id})`);
    for (const row of [header, ...rows]) {
      output.push(
        `  ${row
          .map((cell, index) => cell.padEnd(widths[index] ?? 0))
          .join("  ")
          .trimEnd()}`,
      );
    }
  }
  return output;
}

/** The page or site a lesson asked for, on a line of its own. */
export function askedFor({ siteRequests = [] }: Pick<Unwritten, "siteRequests">): string[] {
  return siteRequests.map(
    ({ site, page, reason }) => `    asked for ${clean(page ?? site ?? "")}: ${clean(reason)}`,
  );
}

function unwrittenLines(unwritten: readonly Unwritten[], rigArg: string): string[] {
  if (unwritten.length === 0) return [];
  return [
    "",
    "Not written by the latest build",
    ...unwritten.flatMap((problem) => [
      `  ${problem.scope.replace(/^node:/, "")} (${problem.outcome}): ${clean(problem.message)}`,
      ...askedFor(problem),
    ]),
    `try again with: rig build ${rigArg}`,
  ];
}

export function formatStatus(report: StatusReport, rigArg: string, plain: boolean): string {
  const { rig, coverage, phases, next, flags, diagnostics } = report;
  const lines = [
    `${rig.title} (${rig.id}) - ${coverage.curriculumStatus ?? "curriculum unavailable"}`,
    `levels: ${coverage.levels.map(({ id, label }) => `${id} ${label}`).join(", ")}`,
    `bridges: ${coverage.bridges.map(({ label }) => label).join(", ") || "none"}`,
    `citations: ${coverage.citations}`,
  ];
  if (coverage.curriculumStatus === "proposed") {
    const size = coverage.tracks.reduce((count, track) => count + track.nodes.length, 0);
    lines.push(
      `${coverage.tracks.length} tracks, ${size} nodes`,
      `approve the topic list first: rig approve ${rigArg}`,
    );
  }
  lines.push("", "Phase plan");
  for (const phase of phases) {
    const marker = phaseSymbols[phase.state][plain ? 0 : 1];
    lines.push(
      `  ${marker} ${phase.id}  ${phase.title}  ${phase.done}/${phase.total}${phase.reason === undefined ? "" : `  ${phase.reason}`}`,
    );
  }
  lines.push(next === null ? "every phase is done" : `next: ${next}`);
  if (coverage.curriculumStatus === "approved") {
    lines.push("", "Coverage", ...matrix(coverage, plain), "", "Totals");
    for (const [id, total] of [
      ...Object.entries(coverage.totals.levels),
      ...Object.entries(coverage.totals.bridges),
    ]) {
      lines.push(`  ${id}  ${total.written}/${total.expected} (${total.reviewed} reviewed)`);
    }
    const { cards, scenarios } = coverage.totals;
    lines.push(
      `  cards ${cards.carded}/${cards.rows} (${cards.rowsWithoutId} rows without id)`,
      `  bosses with enough scenarios ${scenarios.withEnough}/${scenarios.bosses}`,
      `  ${coverage.totals.drafts} drafts awaiting rig review`,
      `  ${coverage.totals.uncitedBeats} uncited beats`,
    );
  }
  if (flags.available) {
    const descriptions = flags.flags.map(
      ({ node, level, bridge, count }) =>
        `${[node, level, bridge].filter(Boolean).join("/")} (${count})`,
    );
    lines.push(`learner flags: ${descriptions.join(", ") || "none"}`);
  } else {
    lines.push(flags.reason);
  }
  if (diagnostics.errors > 0) {
    lines.push(
      `${diagnostics.errors} ${diagnostics.errors === 1 ? "error" : "errors"}: run rig validate ${rigArg}`,
    );
  }
  lines.push(...unwrittenLines(report.unwritten, rigArg));
  lines.push(...requestLines(report.siteRequests, rigArg));
  return `${lines.join("\n")}\n`;
}

/** One command per depth that writes these lessons again. */
function rewriteCommands(
  lessons: readonly { readonly node: string; readonly level: string }[],
  rigArg: string,
): string[] {
  const depths = new Map<string, Set<string>>();
  for (const { node, level } of lessons) {
    depths.set(level, (depths.get(level) ?? new Set()).add(node));
  }
  return [...depths]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(
      ([level, nodes]) =>
        `rig author ${rigArg} --level ${level} ${[...nodes].map((node) => `--node ${node}`).join(" ")} --regenerate`,
    );
}

/** The sites and pages lessons asked for, one group each, and how to answer them. */
export function requestLines(requests: readonly SiteRequestView[], rigArg: string): string[] {
  if (requests.length === 0) return [];
  const group = ({ target, state, lessons }: SiteRequestView) => {
    const name = clean(target.type === "site" ? target.host : target.url);
    const ready = target.type === "site" ? "allowed now" : "in the plan now";
    return [
      `  ${name}${state === "ready" ? ` (${ready})` : ""}`,
      ...lessons.map(
        ({ node, title, level, reason, written }) =>
          `    ${clean(title)} (${node}) ${level}${written ? "" : ", not written"}: ${clean(reason)}`,
      ),
      ...(state === "ready"
        ? rewriteCommands(lessons, rigArg).map((command) => `    To rewrite: ${command}`)
        : []),
    ];
  };
  return [
    "",
    "Sites lessons asked for",
    ...requests.flatMap(group),
    ...(requests.some(({ state }) => state === "open")
      ? [
          `Answer them with \`rig plan edit ${rigArg} --allow-request <site>\` or \`--refuse-request <site>\`.`,
        ]
      : []),
  ];
}

/** After an answer: the lessons that may use what they asked for, and how to rewrite them. */
export function answeredLines(
  requests: ReturnType<typeof lessonRequests>,
  rigArg: string,
): string[] {
  if (requests.length === 0) return [];
  const lessons = requests.map(({ node, depth }) => ({ node, level: depth }));
  return [
    ...requests.map(
      ({ node, depth, site, page, reason }) =>
        `${node} ${depth} asked for ${clean(site ?? page ?? "")}: ${clean(reason)}`,
    ),
    ...rewriteCommands(lessons, rigArg).map((command) => `To rewrite, run ${command}`),
  ];
}
