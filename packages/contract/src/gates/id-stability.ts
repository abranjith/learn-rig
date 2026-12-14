import { type Diagnostic, error, warning } from "../diagnostics.js";
import type { PracticeItem, Rig } from "../model.js";
import { CURRICULUM_FILE, RIG_MANIFEST_FILE } from "../version.js";

interface IdState {
  readonly retired: boolean;
  readonly file: string;
  readonly hash?: string;
}

interface IdSets {
  readonly tracks: Map<string, IdState>;
  readonly nodes: Map<string, IdState>;
  readonly items: Map<string, IdState & { readonly item: PracticeItem }>;
  readonly bridges: Map<string, IdState>;
  /** Every id listed in some `formerly`, per entity. */
  readonly nodeAliases: Set<string>;
  readonly itemAliases: Set<string>;
}

function collect(rig: Rig): IdSets {
  const sets: IdSets = {
    tracks: new Map(),
    nodes: new Map(),
    items: new Map(),
    bridges: new Map(),
    nodeAliases: new Set(),
    itemAliases: new Set(),
  };
  for (const track of rig.curriculum?.tracks ?? []) {
    sets.tracks.set(track.id, { retired: track.retired, file: CURRICULUM_FILE });
    for (const node of track.nodes) {
      sets.nodes.set(node.id, { retired: node.retired || track.retired, file: CURRICULUM_FILE });
      for (const old of node.formerly) {
        sets.nodeAliases.add(old);
      }
    }
  }
  for (const content of rig.content.values()) {
    for (const item of content.practice) {
      sets.items.set(item.id, {
        retired: item.retired,
        file: item.file,
        hash: item.contentHash,
        item,
      });
      for (const old of item.formerly) {
        sets.itemAliases.add(old);
      }
    }
  }
  for (const bridge of rig.manifest.bridges) {
    sets.bridges.set(bridge.id, { retired: false, file: RIG_MANIFEST_FILE });
  }
  return sets;
}

/**
 * Plan §7: ids that learner history points to never disappear or come back. Compares a rig with
 * its previous state (the last commit, or a git ref for `rig validate --against`). Beats, rows
 * and source records are out of scope (decision D7): flags on them are tied to content hashes.
 * When the previous curriculum is `proposed`, track and node ids are not checked (FEAT-005 D4).
 */
export function idStabilityGate(current: Rig, previous: Rig): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (current.manifest.uuid !== previous.manifest.uuid) {
    out.push(
      error(
        "id.uuid.changed",
        RIG_MANIFEST_FILE,
        "uuid",
        `the rig uuid changed from ${previous.manifest.uuid}; it identifies the rig forever and must never change`,
        current.locate(RIG_MANIFEST_FILE, ["uuid"]),
      ),
    );
  }
  const now = collect(current);
  const before = collect(previous);

  const checkEntity = (
    label: string,
    beforeMap: ReadonlyMap<string, IdState>,
    nowMap: ReadonlyMap<string, IdState>,
    aliases: ReadonlySet<string>,
    retireHint: string,
  ) => {
    for (const [id, old] of beforeMap) {
      const present = nowMap.get(id);
      if (present === undefined) {
        if (!aliases.has(id)) {
          out.push(
            error(
              "id.removed",
              old.file,
              id,
              `${label} \`${id}\` disappeared; ${retireHint} instead of deleting it`,
            ),
          );
        }
      } else if (old.retired && !present.retired) {
        out.push(
          error(
            "id.unretired",
            present.file,
            id,
            `${label} \`${id}\` was retired and cannot come back; use a new id`,
          ),
        );
      }
    }
  };

  // FEAT-005 D4: a proposed curriculum is not id-stable. Nothing can point to its tracks and
  // nodes yet, because every content op requires an approved curriculum.
  const proposed = previous.curriculum?.status === "proposed";
  if (!proposed) {
    checkEntity("track", before.tracks, now.tracks, new Set(), "mark it `retired: true`");
    checkEntity(
      "node",
      before.nodes,
      now.nodes,
      now.nodeAliases,
      "mark it `retired: true` or list it in the new node's `formerly`",
    );
  }
  checkEntity(
    "practice item",
    before.items,
    now.items,
    now.itemAliases,
    "mark it `retired: true` or list it in the new item's `formerly`",
  );
  checkEntity("bridge", before.bridges, now.bridges, new Set(), "keep the bridge declared");

  for (const [id, state] of now.items) {
    const old = before.items.get(id);
    if (old !== undefined && !old.retired && !state.retired && old.hash !== state.hash) {
      out.push(
        error(
          "id.item.changed",
          state.file,
          `items[${state.item.index}]`,
          `practice item \`${id}\` changed; a changed question or answer needs a new id; retire the old one`,
          current.locate(state.file, ["items", state.item.index]),
        ),
      );
    }
  }

  const known = (id: string, map: ReadonlyMap<string, IdState>, aliases: ReadonlySet<string>) =>
    map.has(id) || aliases.has(id);
  for (const alias of proposed ? [] : now.nodeAliases) {
    if (!before.nodeAliases.has(alias) && !known(alias, before.nodes, before.nodeAliases)) {
      out.push(
        warning(
          "id.alias.unknown",
          CURRICULUM_FILE,
          alias,
          `\`${alias}\` is listed in \`formerly\` but never existed`,
        ),
      );
    }
  }
  for (const alias of now.itemAliases) {
    if (!before.itemAliases.has(alias) && !known(alias, before.items, before.itemAliases)) {
      out.push(
        warning(
          "id.alias.unknown",
          "practice.yaml",
          alias,
          `\`${alias}\` is listed in \`formerly\` but never existed`,
        ),
      );
    }
  }
  return out;
}
