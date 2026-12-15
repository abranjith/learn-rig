import { levelId } from "../ids.js";
import type { NodeContent, Rig } from "../model.js";
import { DEFAULT_SCENARIOS } from "../ops/args.js";
import type { CurriculumNode } from "../schemas/curriculum.js";
import { expectedLayer, expectsOverlay } from "./applicability.js";
import { activeScenarioCount, cardCoverage } from "./practice.js";

export type Cell = "none" | "draft" | "reviewed" | "n/a";
export interface CoverageTotal {
  expected: number;
  written: number;
  reviewed: number;
}

export interface NodeCoverage {
  id: string;
  title: string;
  role: CurriculumNode["role"];
  levels: Record<string, Cell>;
  bridges: Record<string, Cell>;
  followUps: Record<string, number>;
  bridgeQuestions: Record<string, Record<string, number>>;
  uncitedBeats: number;
  cards?: { rows: number; carded: number };
  scenarios?: number;
}

export interface RigCoverage {
  levels: { id: string; label: string }[];
  bridges: { id: string; label: string }[];
  citations: Rig["manifest"]["citations"];
  curriculumStatus: NonNullable<Rig["curriculum"]>["status"] | null;
  tracks: { id: string; title: string; nodes: NodeCoverage[] }[];
  totals: {
    levels: Record<string, CoverageTotal>;
    bridges: Record<string, CoverageTotal>;
    drafts: number;
    cards: { rows: number; carded: number; rowsWithoutId: number };
    scenarios: { bosses: number; withEnough: number };
    uncitedBeats: number;
  };
}

function fileCell(file: { meta: { status: string } | undefined } | undefined): Cell {
  return file === undefined ? "none" : file.meta?.status === "reviewed" ? "reviewed" : "draft";
}

function coverNode(
  node: CurriculumNode,
  content: NodeContent | undefined,
  levels: RigCoverage["levels"],
  bridges: RigCoverage["bridges"],
): NodeCoverage {
  const active = (content?.practice ?? []).filter(
    (item) => !item.retired && item.role === "follow_up",
  );
  const count = (level: string, bridge?: string) =>
    active.filter((item) => item.level === level && item.bridge === bridge).length;
  const { rows, carded } = cardCoverage(content);
  return {
    id: node.id,
    ...(node.role === "boss"
      ? { scenarios: activeScenarioCount(content) }
      : { cards: { rows, carded } }),
    title: node.title,
    role: node.role,
    levels: Object.fromEntries(
      levels.map(({ id }, index) => [
        id,
        expectedLayer(node, id)
          ? fileCell(content?.layers.find((layer) => layer.level === index))
          : "n/a",
      ]),
    ),
    bridges: Object.fromEntries(
      bridges.map(({ id }) => [
        id,
        expectsOverlay(node, content)
          ? fileCell(content?.overlays.find((overlay) => overlay.bridge === id))
          : "n/a",
      ]),
    ),
    followUps: Object.fromEntries(levels.map(({ id }) => [id, count(id)])),
    bridgeQuestions: Object.fromEntries(
      bridges.map(({ id }) => [
        id,
        Object.fromEntries(levels.map((level) => [level.id, count(level.id, id)])),
      ]),
    ),
    uncitedBeats: (content?.layers ?? []).reduce((sum, layer) => sum + layer.uncitedBeatCount, 0),
  };
}

function summarize(cells: readonly (Cell | undefined)[]): CoverageTotal {
  return {
    expected: cells.filter((cell) => cell !== "n/a" && cell !== undefined).length,
    written: cells.filter((cell) => cell === "draft" || cell === "reviewed").length,
    reviewed: cells.filter((cell) => cell === "reviewed").length,
  };
}

/** Coverage from loaded rig files, optionally narrowed to one track for display. */
export function rigCoverage(rig: Rig, trackId?: string): RigCoverage {
  const levels = rig.manifest.levels.map(({ label }, index) => ({ id: levelId(index), label }));
  const bridges = rig.manifest.bridges.map(({ id, label }) => ({ id, label }));
  const tracks = (rig.curriculum?.tracks ?? [])
    .filter((track) => !track.retired && (trackId === undefined || track.id === trackId))
    .map(({ id, title, nodes }) => ({
      id,
      title,
      nodes: nodes
        .filter((node) => !node.retired)
        .map((node) => coverNode(node, rig.content.get(node.id), levels, bridges)),
    }));
  const nodes = tracks.flatMap((track) => track.nodes);
  const cards = { rows: 0, carded: 0, rowsWithoutId: 0 };
  const scenarios = { bosses: 0, withEnough: 0 };
  for (const node of nodes) {
    if (node.scenarios !== undefined) {
      scenarios.bosses += 1;
      if (node.scenarios >= DEFAULT_SCENARIOS) scenarios.withEnough += 1;
    }
    if (node.cards !== undefined) {
      cards.rows += node.cards.rows;
      cards.carded += node.cards.carded;
      cards.rowsWithoutId += cardCoverage(rig.content.get(node.id)).rowsWithoutId;
    }
  }
  const levelTotals = levels.map(
    ({ id }) => [id, summarize(nodes.map((node) => node.levels[id]))] as const,
  );
  const bridgeTotals = bridges.map(
    ({ id }) => [id, summarize(nodes.map((node) => node.bridges[id]))] as const,
  );
  return {
    levels,
    bridges,
    citations: rig.manifest.citations,
    curriculumStatus: rig.curriculum?.status ?? null,
    tracks,
    totals: {
      cards,
      scenarios,
      levels: Object.fromEntries(levelTotals),
      bridges: Object.fromEntries(bridgeTotals),
      drafts: [...levelTotals, ...bridgeTotals].reduce(
        (sum, [, total]) => sum + total.written - total.reviewed,
        0,
      ),
      uncitedBeats: nodes.reduce((sum, node) => sum + node.uncitedBeats, 0),
    },
  };
}
