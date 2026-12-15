import { levelId, type Rig, type SourceRecord } from "@learn-rig/contract";

export interface RefreshScope {
  readonly track?: string | undefined;
  readonly node?: string | undefined;
}

export interface CitedRecord {
  readonly node: string;
  readonly record: SourceRecord;
  readonly citedBy: { readonly layers: readonly string[]; readonly overlays: readonly string[] };
}

export interface CitationsInScope {
  readonly cited: readonly CitedRecord[];
  readonly uncitedRecords: number;
}

export function checkRefreshScope(scope: RefreshScope, rig: Rig | undefined): string[] {
  if (rig === undefined) return [];
  const tracks = rig.curriculum?.tracks.filter(({ retired }) => !retired) ?? [];
  if (scope.track !== undefined && !tracks.some(({ id }) => id === scope.track)) {
    return [`unknown or retired track "${scope.track}"`];
  }
  if (
    scope.node !== undefined &&
    !tracks.some(({ nodes }) => nodes.some(({ id, retired }) => !retired && id === scope.node))
  ) {
    return [`unknown or retired node "${scope.node}"`];
  }
  return [];
}

/** Finds source records cited by content bodies in active curriculum nodes. */
export function citedRecords(rig: Rig, scope: RefreshScope): CitationsInScope {
  const cited: CitedRecord[] = [];
  let uncitedRecords = 0;
  for (const track of rig.curriculum?.tracks ?? []) {
    if (track.retired || (scope.track !== undefined && track.id !== scope.track)) continue;
    for (const { id: node, retired } of track.nodes) {
      if (retired || (scope.node !== undefined && node !== scope.node)) continue;
      const content = rig.content.get(node);
      if (content === undefined) continue;
      const references = new Map<string, { layers: string[]; overlays: string[] }>();
      const add = (ids: Iterable<string>, kind: "layers" | "overlays", name: string) => {
        for (const id of new Set(ids)) {
          const unit = references.get(id) ?? { layers: [], overlays: [] };
          unit[kind].push(name);
          references.set(id, unit);
        }
      };
      for (const layer of content.layers) {
        add(
          [
            ...layer.beats.flatMap(({ cite }) => cite),
            ...layer.cheatsheets.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)),
          ],
          "layers",
          levelId(layer.level),
        );
      }
      for (const overlay of content.overlays) {
        add(
          overlay.mappings.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)),
          "overlays",
          overlay.bridge,
        );
      }
      for (const record of content.sources) {
        const citedBy = references.get(record.id);
        if (citedBy === undefined) uncitedRecords += 1;
        else {
          const { id, via, section, fetchedAt, hash } = record;
          cited.push({
            node,
            record: { id, via, ...(section === undefined ? {} : { section }), fetchedAt, hash },
            citedBy,
          });
        }
      }
    }
  }
  return { cited, uncitedRecords };
}
