import type { Diagnostic } from "../diagnostics.js";
import type { Layer, NodeContent, Rig } from "../model.js";
import type { Curriculum, CurriculumNode, Track } from "../schemas/curriculum.js";

/** Extra inputs some gates use. `rig validate` passes `previous` only with `--against`. */
export interface GateContext {
  /** The rig as it was before (last commit, or a git ref): turns on the id-stability gate. */
  readonly previous?: Rig;
  /**
   * Source ids the runner recorded for each node in this task, plus those carried over from
   * the layer's previous version (FEAT-004). When given, citations must be among them.
   */
  readonly recordedSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
  readonly staleSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
}

/** A pure validation gate. */
export type Gate = (rig: Rig, context: GateContext) => Diagnostic[];

export interface NodeInfo {
  readonly node: CurriculumNode;
  readonly track: Track;
  readonly trackIndex: number;
  readonly nodeIndex: number;
  /** Retired itself, or in a retired track. */
  readonly retired: boolean;
}

/** Every node of a curriculum by id (first occurrence wins; duplicates are the structure gate's job). */
export function indexNodes(curriculum: Curriculum | undefined): Map<string, NodeInfo> {
  const out = new Map<string, NodeInfo>();
  for (const [trackIndex, track] of (curriculum?.tracks ?? []).entries()) {
    for (const [nodeIndex, node] of track.nodes.entries()) {
      if (!out.has(node.id)) {
        out.set(node.id, {
          node,
          track,
          trackIndex,
          nodeIndex,
          retired: node.retired || track.retired,
        });
      }
    }
  }
  return out;
}

/**
 * Former node ids → current ids, with chains flattened: if c lists b in `formerly` and b lists
 * a, both a and b map to c.
 */
export function nodeAliases(curriculum: Curriculum | undefined): Map<string, string> {
  const direct = new Map<string, string>();
  for (const track of curriculum?.tracks ?? []) {
    for (const node of track.nodes) {
      for (const old of node.formerly) {
        if (!direct.has(old)) {
          direct.set(old, node.id);
        }
      }
    }
  }
  return flattenAliases(direct);
}

/** Resolves alias chains so every alias maps straight to the final id. Cycles stop safely. */
export function flattenAliases(direct: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const alias of direct.keys()) {
    let current = direct.get(alias) ?? alias;
    const seen = new Set([alias]);
    while (direct.has(current) && !seen.has(current)) {
      seen.add(current);
      current = direct.get(current) ?? current;
    }
    out.set(alias, current);
  }
  return out;
}

/** The layer of a folder at a level, if authored. */
export function layerAt(content: NodeContent | undefined, level: number): Layer | undefined {
  return content?.layers.find((layer) => layer.level === level);
}

/** Line of a node in `curriculum.yaml`. */
export function nodeLine(
  rig: Rig,
  info: NodeInfo,
  ...rest: (string | number)[]
): number | undefined {
  return rig.locate("curriculum.yaml", [
    "tracks",
    info.trackIndex,
    "nodes",
    info.nodeIndex,
    ...rest,
  ]);
}

export function nodeField(info: NodeInfo, ...rest: string[]): string {
  const base = `tracks[${info.trackIndex}].nodes[${info.nodeIndex}]`;
  return rest.length === 0 ? base : `${base}.${rest.join(".")}`;
}
