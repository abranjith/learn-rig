import {
  canonicalJson,
  levelId,
  type RefreshPlan,
  type Rig,
  type SourceVia,
  sha256,
} from "@learn-rig/contract";
import type { TaskPlan } from "../ops/types.js";
import { type AffectedNode, affectedUnits } from "./affected.js";
import type { SourceCheck } from "./check.js";
import type { CitationsInScope } from "./cited.js";
import type { RefreshTaskData } from "./plan.js";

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

/** The report with the exact list a rewrite would work through, and what stands for it. */
export type RefreshPreviewReport = RefreshReport & Pick<RefreshPlan, "digest" | "rewrite">;

const byNode = (a: { readonly node: string }, b: { readonly node: string }) =>
  a.node < b.node ? -1 : a.node > b.node ? 1 : 0;

/**
 * What the planned tasks would rewrite, after the limit. The digest covers every source as it was
 * read and this list; dates and costs are left out, so checking twice gives the same one.
 */
export async function refreshPreview(
  rig: Rig,
  checks: readonly SourceCheck[],
  report: RefreshReport,
  tasks: readonly TaskPlan[],
): Promise<RefreshPlan> {
  const rewrite = tasks
    .map(({ data }) => {
      const { node, units } = data as RefreshTaskData;
      const levels = units.filter(({ writeLayer }) => writeLayer).map(({ level }) => level);
      const bridges = units.flatMap((unit) =>
        unit.bridges.filter(({ writeOverlay }) => writeOverlay).map(({ id }) => id),
      );
      const reviewed = (rig.content.get(node)?.layers ?? [])
        .filter(({ meta }) => meta?.status === "reviewed")
        .map(({ level }) => levelId(level));
      return {
        node,
        levels: [...levels].sort(),
        bridges: [...new Set(bridges)].sort(),
        checkedByPerson: levels.filter((level) => reviewed.includes(level)).sort(),
      };
    })
    .sort(byNode);
  const planned = new Set(rewrite.map(({ node }) => node));
  const left = new Map<string, { levels: Set<string>; bridges: Set<string> }>();
  for (const { node, levels, overlays } of [
    ...report.affected.filter(({ node }) => !planned.has(node)),
    ...report.notRefreshed,
  ]) {
    const units = left.get(node) ?? { levels: new Set(), bridges: new Set() };
    for (const level of levels) units.levels.add(level);
    for (const overlay of overlays) units.bridges.add(overlay);
    left.set(node, units);
  }
  const read = checks
    .map((check) => [
      check.node,
      check.recordId,
      check.result,
      check.result === "unreadable" ? null : check.hash,
    ])
    .map((entry) => ({ entry, key: canonicalJson(entry) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ entry }) => entry);
  return {
    digest: await sha256(canonicalJson({ checks: read, rewrite })),
    checked: report.checked,
    unchanged: report.unchanged,
    changed: report.changed.map(({ node, recordId, via, fetchedAt }) => ({
      node,
      recordId,
      via,
      fetchedAt,
    })),
    unreadable: report.unreadable.flatMap((check) =>
      check.result === "unreadable"
        ? [
            {
              node: check.node,
              recordId: check.recordId,
              via: check.via,
              code: check.problem.code,
            },
          ]
        : [],
    ),
    rewrite,
    leftAlone: [...left]
      .map(([node, { levels, bridges }]) => ({
        node,
        levels: [...levels].sort(),
        bridges: [...bridges].sort(),
      }))
      .sort(byNode),
  };
}

export const REFRESH_CHANGED =
  "the sources changed again since this list was made; nothing was rewritten. Look at the new list and run the command again";

/** What the learner decides on: how much is rewritten, and what a person has to check again. */
export function rewriteLines({
  rewrite,
  unreadable,
}: Pick<RefreshPreviewReport, "rewrite" | "unreadable">): string[] {
  if (rewrite.length === 0) {
    return [
      unreadable.length === 0
        ? "nothing to rewrite: every cited source is unchanged"
        : "nothing to rewrite; pass --include-unreadable to rewrite lessons that cite unreadable sources",
    ];
  }
  const checked = rewrite.flatMap(({ checkedByPerson }) => checkedByPerson).length;
  return checked === 0
    ? []
    : [
        `${checked} of these lessons ${checked === 1 ? "was" : "were"} checked by a person and will need checking again.`,
      ];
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
