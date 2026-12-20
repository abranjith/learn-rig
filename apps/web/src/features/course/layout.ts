import { HIGHLIGHT_TONES, type HighlightTone, type MasteryState } from "@learn-rig/ui";
import { depthLabel } from "../../copy/index.js";
import { type AvailableRig, type Coverage, type Curriculum, writtenLevels } from "./types.js";

type Levels = AvailableRig["manifest"]["levels"];
type LevelId = Levels[number]["id"];
type Mastery = Readonly<Record<string, MasteryState>>;
export type BlockState = "new" | "read" | "next" | "challenge" | "hidden";
export interface FlowBlock {
  id: string;
  laneId: string;
  index: number;
  order: number;
  role: "overview" | "concept" | "boss";
  state: BlockState;
  mastery: MasteryState;
  title: string;
  summary?: string;
  requires: string[];
  depths: { id: LevelId; label: string; written: boolean }[];
  firstDepth?: LevelId;
}
export interface FlowLane {
  id: string;
  title: string;
  index: number;
  tone: HighlightTone;
  read: number;
  total: number;
  hasHidden: boolean;
  blocks: FlowBlock[];
}
export interface FlowConnector {
  id: string;
  from: string;
  to: string;
  kind: "sequence" | "prerequisite";
  done: boolean;
  visibility: "always" | "focus";
}
export type LaneLayout = ReturnType<typeof laneLayout>;
// Mirrors suggestNextNodes in @learn-rig/store for a single course.
export function upNext(lanes: FlowLane[], mastery: Mastery) {
  for (const lane of lanes)
    for (const b of lane.blocks)
      if (
        b.role !== "boss" &&
        b.firstDepth &&
        (mastery[b.id] ?? "unseen") === "unseen" &&
        b.requires.every((id) => (mastery[id] ?? "unseen") !== "unseen")
      )
        return b.id;
  return undefined;
}
export function laneLayout({
  curriculum,
  coverage,
  levels,
  mastery,
  revealed,
}: {
  curriculum: Curriculum;
  coverage: Coverage;
  levels: Levels;
  /** Unknown while mastery loads or if the request failed. */
  mastery: Mastery | undefined;
  revealed?: Readonly<Record<string, boolean>> | undefined;
}) {
  const cells = new Map(coverage.tracks.flatMap((t) => t.nodes.map((n) => [n.id, n] as const)));
  const active = new Map<string, FlowBlock>();
  const lanes: FlowLane[] = [];
  const summary = { read: 0, total: 0 };
  for (const track of curriculum.tracks) {
    if (track.retired) continue;
    const index = lanes.length;
    const lane: FlowLane = {
      id: track.id,
      title: track.title,
      index,
      tone: HIGHLIGHT_TONES[index % HIGHLIGHT_TONES.length] ?? "yellow",
      read: 0,
      total: 0,
      hasHidden: false,
      blocks: [],
    };
    lanes.push(lane);
    for (const node of track.nodes) {
      if (node.retired) continue;
      const { id, title, role } = node;
      const written = new Set(writtenLevels(coverage, cells.get(id)).map((l) => l.id));
      const depths =
        role === "boss"
          ? []
          : levels.map(({ id }, i) => ({
              id,
              label: depthLabel(levels, i),
              written: written.has(id),
            }));
      const first = depths.find((d) => d.written);
      const state = mastery?.[id] ?? "unseen";
      const block: FlowBlock = {
        id,
        title,
        role,
        laneId: lane.id,
        index: lane.blocks.length,
        order: active.size,
        requires: [...new Set(node.requires)],
        mastery: state,
        state: role === "boss" ? "challenge" : state === "unseen" ? "new" : "read",
        depths,
        ...(first && { firstDepth: first.id }),
        ...(node.summary && { summary: node.summary }),
      };
      active.set(id, block);
      lane.blocks.push(block);
      if (role !== "boss") {
        lane.total++;
        if (state !== "unseen") lane.read++;
      }
    }
    summary.read += lane.read;
    summary.total += lane.total;
  }
  for (const b of active.values()) b.requires = b.requires.filter((id) => active.has(id));
  const next = mastery ? upNext(lanes, mastery) : undefined;
  const connectors: FlowConnector[] = [];
  const prerequisites: FlowConnector[] = [];
  function connect(from: FlowBlock, to: FlowBlock, kind: FlowConnector["kind"]) {
    const edge: FlowConnector = {
      id: `${from.id}->${to.id}`,
      from: from.id,
      to: to.id,
      kind,
      done: from.mastery !== "unseen",
      visibility: "always",
    };
    connectors.push(edge);
    if (kind === "prerequisite") prerequisites.push(edge);
  }
  for (const lane of lanes)
    for (const b of lane.blocks) {
      if (b.id === next) b.state = "next";
      else if (b.role !== "boss" && revealed?.[b.id] === false) {
        b.state = "hidden";
        b.title = "";
        delete b.summary;
        lane.hasHidden = true;
      }
      const previous = lane.blocks[b.index - 1];
      if (previous) connect(previous, b, "sequence");
      for (const id of b.requires) {
        const from = active.get(id);
        if (from && from.laneId !== lane.id) connect(from, b, "prerequisite");
      }
    }
  if (prerequisites.length > 8) for (const edge of prerequisites) edge.visibility = "focus";
  return { lanes, connectors, summary, upNext: next };
}
