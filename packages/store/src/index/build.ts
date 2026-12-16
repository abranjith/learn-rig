import {
  type Block,
  CURRICULUM_FILE,
  type Diagnostic,
  error,
  indexNodes,
  levelId,
  type Rig,
  flattenAliases as resolveAliases,
  textOf,
} from "@learn-rig/contract";
import type {
  idxBridge,
  idxBridgeEntry,
  idxIdAlias,
  idxLayer,
  idxNode,
  idxPracticeItem,
  idxPrerequisite,
  idxTrack,
  SearchDocument,
} from "../db/schema.js";

export interface IndexRows {
  tracks: (typeof idxTrack.$inferInsert)[];
  nodes: (typeof idxNode.$inferInsert)[];
  aliases: (typeof idxIdAlias.$inferInsert)[];
  prerequisites: (typeof idxPrerequisite.$inferInsert)[];
  layers: (typeof idxLayer.$inferInsert)[];
  bridges: (typeof idxBridge.$inferInsert)[];
  overlays: (typeof idxBridgeEntry.$inferInsert)[];
  practice: (typeof idxPracticeItem.$inferInsert)[];
  search: SearchDocument[];
  diagnostics: Diagnostic[];
}

export function flattenAliases(direct: ReadonlyMap<string, string>) {
  const aliases = resolveAliases(direct);
  const cycles: string[] = [];
  for (const [alias, canonical] of aliases) {
    if (alias === canonical || direct.has(canonical)) {
      aliases.delete(alias);
      cycles.push(alias);
    }
  }
  return { aliases, cycles };
}

function blockText(block: Block): string {
  switch (block.kind) {
    case "prose":
      return textOf(block.node);
    case "callout":
      return block.blocks.map(blockText).join(" ");
    case "compare":
      return [...block.columns, ...block.rows.flat()].join(" ");
    case "diagram":
      return block.code;
    case "analogy":
      return [block.familiar, block.concept, block.breaks, ...block.blocks.map(blockText)].join(
        " ",
      );
  }
}

export function buildIndexRows(rig: Rig, rigUuid = rig.manifest.uuid): IndexRows {
  const result: IndexRows = {
    tracks: [],
    nodes: [],
    aliases: [],
    prerequisites: [],
    layers: [],
    bridges: [],
    overlays: [],
    practice: [],
    search: [],
    diagnostics: [],
  };
  const nodes = indexNodes(rig.curriculum);
  const nodeAliases = new Map<string, string>();
  const itemAliases = new Map<string, string>();
  const itemIds = new Set<string>();
  const bridgeIds = new Set<string>();
  const trackIds = new Set<string>();
  const levelIds = rig.manifest.levels.map((_, index) => levelId(index));

  for (const [position, track] of (rig.curriculum?.tracks ?? []).entries()) {
    if (trackIds.has(track.id)) continue;
    trackIds.add(track.id);
    result.tracks.push({
      rigUuid,
      trackId: track.id,
      position,
      title: track.title,
      isRetired: track.retired,
    });
  }
  for (const [position, bridge] of rig.manifest.bridges.entries()) {
    if (bridgeIds.has(bridge.id)) continue;
    bridgeIds.add(bridge.id);
    result.bridges.push({ rigUuid, bridgeId: bridge.id, position, label: bridge.label });
  }
  for (const [nodeId, info] of nodes) {
    const { node, track, retired } = info;
    const content = rig.content.get(nodeId);
    result.nodes.push({
      rigUuid,
      nodeId,
      trackId: track.id,
      role: node.role,
      title: node.title,
      summary: node.summary ?? null,
      position: info.nodeIndex,
      isRetired: retired,
    });
    for (const former of node.formerly) {
      if (!nodeAliases.has(former)) nodeAliases.set(former, nodeId);
    }
    const base = { rigUuid, nodeId, title: node.title };
    if (!retired)
      result.search.push({
        ...base,
        docType: "node",
        level: null,
        bridgeId: null,
        body: node.summary ?? "",
        aliases: node.aliases.join(" "),
      });
    for (const layer of content?.layers ?? []) {
      if (layer.level < 0 || layer.level >= levelIds.length) continue;
      const generated = layer.meta?.generated;
      // A malformed front matter block leaves no generation timestamp to index.
      if (layer.meta && generated)
        result.layers.push({
          rigUuid,
          nodeId,
          level: layer.level,
          status: layer.meta.status,
          contentHash: layer.contentHash,
          wordCount: layer.wordCount,
          beatCount: layer.beatCount,
          uncitedBeatCount: layer.uncitedBeatCount,
          generatedAt: new Date(generated.at),
          jobId: generated.by === "runner" ? generated.job : null,
          filePath: layer.file,
        });
      if (retired) continue;
      const blocks = [
        ...layer.hunches.flatMap(({ prompt, reveal }) => [...prompt, ...(reveal ?? [])]),
        ...layer.beats.flatMap(({ blocks }) => blocks),
      ];
      result.search.push({
        ...base,
        docType: "layer",
        level: layer.level,
        bridgeId: null,
        body: blocks.map(blockText).join(" "),
        aliases: "",
      });
      for (const sheet of layer.cheatsheets)
        result.search.push({
          ...base,
          docType: "cheat_sheet",
          level: layer.level,
          bridgeId: null,
          body: sheet.rows.map(({ term, text }) => [term, text].join(" ")).join(" "),
          aliases: "",
        });
    }
    for (const overlay of content?.overlays ?? []) {
      if (!bridgeIds.has(overlay.bridge)) continue;
      if (overlay.meta)
        result.overlays.push({
          rigUuid,
          nodeId,
          bridgeId: overlay.bridge,
          status: overlay.meta.status,
          contentHash: overlay.contentHash,
          filePath: overlay.file,
        });
      if (!retired)
        result.search.push({
          ...base,
          docType: "bridge_entry",
          level: null,
          bridgeId: overlay.bridge,
          body: [
            ...overlay.mappings.flatMap(({ rows }) =>
              rows.map(({ from, to, note }) => [from, to, note].join(" ")),
            ),
            ...overlay.falseFriends.map(({ text }) => text),
            ...overlay.breaks.map(({ text }) => text),
          ].join(" "),
          aliases: overlay.meta?.aliases.join(" ") ?? "",
        });
    }
    for (const item of content?.practice ?? []) {
      const level = item.level === undefined ? -1 : levelIds.indexOf(item.level);
      if (
        itemIds.has(item.id) ||
        item.kind.length > 64 ||
        (item.role === "follow_up" && (level < 0 || !item.tests))
      )
        continue;
      itemIds.add(item.id);
      for (const former of item.formerly) {
        if (!itemAliases.has(former)) itemAliases.set(former, item.id);
      }
      result.practice.push({
        rigUuid,
        nodeId,
        itemId: item.id,
        level: level < 0 ? null : level,
        bridgeId: item.bridge ?? null,
        role: item.role,
        kind: item.kind,
        isReviewable: item.reviewable,
        isRetired: retired || item.retired,
        testedBeatId: item.tests ?? null,
        contentHash: item.contentHash,
        filePath: item.file,
      });
    }
  }
  const flattenedNodes = flattenAliases(nodeAliases);
  for (const [nodeId, { node }] of nodes) {
    const prerequisites = new Set(node.requires.map((id) => flattenedNodes.aliases.get(id) ?? id));
    for (const requiresNodeId of prerequisites) {
      if (nodeId !== requiresNodeId && nodes.has(requiresNodeId))
        result.prerequisites.push({ rigUuid, nodeId, requiresNodeId });
    }
  }
  for (const [entity, { aliases, cycles }] of [
    ["node", flattenedNodes],
    ["item", flattenAliases(itemAliases)],
  ] as const) {
    for (const [aliasId, canonicalId] of aliases)
      result.aliases.push({ rigUuid, entity, aliasId, canonicalId });
    for (const alias of cycles)
      result.diagnostics.push(
        error(
          "index.alias.cycle",
          entity === "node" ? CURRICULUM_FILE : "nodes",
          alias,
          "former ids form a cycle",
        ),
      );
  }
  return result;
}
