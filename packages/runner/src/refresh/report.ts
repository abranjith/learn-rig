import type { SourceVia } from "@learn-rig/contract";
import { type AffectedNode, affectedUnits } from "./affected.js";
import type { SourceCheck } from "./check.js";
import type { CitationsInScope } from "./cited.js";

export interface RefreshReport {
  readonly checked: number;
  readonly unchanged: number;
  readonly changed: readonly SourceCheck[];
  readonly unreadable: readonly SourceCheck[];
  readonly skipped: { readonly uncitedRecords: number };
  readonly affected: readonly AffectedNode[];
  readonly notRefreshed: readonly AffectedNode[];
}

export function refreshReport(
  scope: CitationsInScope,
  checks: readonly SourceCheck[],
  includeUnreadable: boolean,
): RefreshReport {
  return {
    checked: checks.length,
    unchanged: checks.filter(({ result }) => result === "unchanged").length,
    changed: checks.filter(({ result }) => result === "changed"),
    unreadable: checks.filter(({ result }) => result === "unreadable"),
    skipped: { uncitedRecords: scope.uncitedRecords },
    ...affectedUnits(scope.cited, checks, includeUnreadable),
  };
}

export function unitsDescription({ levels, overlays }: AffectedNode): string {
  return [...levels, ...overlays.map((id) => `${id} overlay`)].join(", ");
}

export function describeSource(via: SourceVia): string {
  if (via.type === "web") return via.url;
  if (via.type === "local") return `${via.source}/${via.path}`;
  return `${via.source}/${via.tool}`;
}

export function describeRefresh(report: RefreshReport): string[] {
  return [
    `checked ${report.checked} sources: ${report.unchanged} unchanged, ${report.changed.length} changed, ${report.unreadable.length} unreadable; ${report.skipped.uncitedRecords} records not cited`,
    ...report.changed.map(
      ({ node, recordId, via, fetchedAt }) =>
        `  changed ${node}/${recordId}: ${describeSource(via)} (recorded ${fetchedAt})`,
    ),
    ...report.unreadable.flatMap((check) =>
      check.result === "unreadable"
        ? [
            `  unreadable ${check.node}/${check.recordId}: ${describeSource(check.via)} (${check.problem.code}) ${check.problem.message}`,
          ]
        : [],
    ),
    ...report.affected.map((unit) => `  refresh ${unit.node}: ${unitsDescription(unit)}`),
    ...report.notRefreshed.map(
      (unit) => `  skipped ${unit.node}: ${unitsDescription(unit)} (pass --include-unreadable)`,
    ),
  ];
}
