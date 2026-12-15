import type { SourceCheck } from "./check.js";
import type { CitedRecord } from "./cited.js";

export interface AffectedNode {
  readonly node: string;
  readonly levels: readonly string[];
  readonly overlays: readonly string[];
  readonly because: readonly string[];
}

interface Units {
  levels: Set<string>;
  overlays: Set<string>;
  because: string[];
}

export function affectedUnits(
  cited: readonly CitedRecord[],
  checks: readonly SourceCheck[],
  includeUnreadable: boolean,
) {
  const byNode = new Map<string, { affected: Units; unreadable: Units }>();
  const create = (): Units => ({ levels: new Set(), overlays: new Set(), because: [] });
  const checksByKey = new Map(checks.map((check) => [`${check.node}/${check.recordId}`, check]));
  for (const { node, record, citedBy } of cited) {
    const result = checksByKey.get(`${node}/${record.id}`)?.result;
    if (result === undefined || result === "unchanged") continue;
    const nodeUnits = byNode.get(node) ?? { affected: create(), unreadable: create() };
    byNode.set(node, nodeUnits);
    const units =
      result === "changed" || includeUnreadable ? nodeUnits.affected : nodeUnits.unreadable;
    for (const level of citedBy.layers) units.levels.add(level);
    for (const overlay of citedBy.overlays) units.overlays.add(overlay);
    units.because.push(record.id);
  }
  const affected: AffectedNode[] = [];
  const notRefreshed: AffectedNode[] = [];
  for (const [node, units] of byNode) {
    const add = (into: AffectedNode[], { levels, overlays, because }: Units) => {
      if (levels.size + overlays.size > 0) {
        into.push({ node, levels: [...levels].sort(), overlays: [...overlays].sort(), because });
      }
    };
    add(affected, units.affected);
    for (const level of units.affected.levels) units.unreadable.levels.delete(level);
    for (const overlay of units.affected.overlays) units.unreadable.overlays.delete(overlay);
    add(notRefreshed, units.unreadable);
  }
  return { affected, notRefreshed };
}
