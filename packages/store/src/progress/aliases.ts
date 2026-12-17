import type { LearnerDatabase } from "../db/open.js";

/** Resolves ids that were renamed (`formerly`) to the current id, per rig. */
export interface Aliases {
  node(rigUuid: string, id: string): string;
  item(rigUuid: string, id: string): string;
}

export const NO_ALIASES: Aliases = { node: (_rig, id) => id, item: (_rig, id) => id };

/** Pure: builds resolvers from alias rows (`idx_id_alias`, already flattened at index time). */
export function aliasesFrom(
  rows: readonly { rigUuid: string; entity: string; aliasId: string; canonicalId: string }[],
): Aliases {
  const maps = { node: new Map<string, string>(), item: new Map<string, string>() };
  for (const { rigUuid, entity, aliasId, canonicalId } of rows) {
    if (entity === "node" || entity === "item")
      maps[entity].set(`${rigUuid}\0${aliasId}`, canonicalId);
  }
  return {
    node: (rig, id) => maps.node.get(`${rig}\0${id}`) ?? id,
    item: (rig, id) => maps.item.get(`${rig}\0${id}`) ?? id,
  };
}

/** Every alias of one rig, or of all rigs. */
export function loadAliases({ sqlite }: LearnerDatabase, rigUuid?: string): Aliases {
  return aliasesFrom(
    sqlite
      .prepare<
        unknown[],
        { rigUuid: string; entity: string; aliasId: string; canonicalId: string }
      >(`
    SELECT rig_uuid AS rigUuid, entity, alias_id AS aliasId, canonical_id AS canonicalId
    FROM idx_id_alias ${rigUuid === undefined ? "" : "WHERE rig_uuid = ?"}
  `)
      .all(...(rigUuid === undefined ? [] : [rigUuid])),
  );
}
