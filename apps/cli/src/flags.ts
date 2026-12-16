import { indexNodes, levelId, levelIndex, nodeAliases, type Rig } from "@learn-rig/contract";
import { openDatabaseReadOnly, openFlags } from "@learn-rig/store";

export interface LearnerFlag {
  node: string;
  level?: string;
  bridge?: string;
  contentHash: string;
  count: number;
}

export type FlagResult =
  | { available: false; reason: string }
  | { available: true; flags: readonly LearnerFlag[] };

/** Read-only flag lookup keyed by the rig's stable uuid. */
export interface FlagSource {
  open(rigUuid: string): Promise<FlagResult>;
}

const unavailableReason = {
  missing: "learner flags appear after you first run `rig serve`",
  newer: "learner flags are unavailable because the database was written by a newer learn-rig",
  unmigrated: "learner flags are unavailable until `rig serve` initializes the database",
};

export function createDbFlagSource(home: string): FlagSource {
  return {
    async open(rigUuid) {
      const result = openDatabaseReadOnly(home);
      if (!result.ok) return { available: false, reason: unavailableReason[result.reason] };
      try {
        return {
          available: true,
          flags: openFlags(result, rigUuid).map((row) => ({
            node: row.nodeId,
            ...(row.level === null ? {} : { level: levelId(row.level) }),
            ...(row.bridgeId === null ? {} : { bridge: row.bridgeId }),
            contentHash: row.contentHash,
            count: 1,
          })),
        };
      } finally {
        result.close();
      }
    },
  };
}

export function currentFlags(result: FlagResult, rig: Rig, track?: string): FlagResult {
  if (!result.available) return result;
  const aliases = nodeAliases(rig.curriculum);
  const nodes = indexNodes(rig.curriculum);
  const flags = new Map<string, LearnerFlag>();
  for (const flag of result.flags) {
    const node = aliases.get(flag.node) ?? flag.node;
    if (track !== undefined && nodes.get(node)?.track.id !== track) continue;
    const content = rig.content.get(node);
    const level = flag.level === undefined ? undefined : levelIndex(flag.level);
    const currentHash =
      flag.bridge === undefined
        ? content?.layers.find((layer) => layer.level === level)?.contentHash
        : content?.overlays.find(({ bridge }) => bridge === flag.bridge)?.contentHash;
    if (currentHash !== flag.contentHash) continue;
    const key = [node, flag.level, flag.bridge].join("/");
    const count = (flags.get(key)?.count ?? 0) + flag.count;
    flags.set(key, { ...flag, node, count });
  }
  return { available: true, flags: [...flags.values()] };
}
