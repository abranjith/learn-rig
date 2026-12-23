import {
  type AssessArgs,
  activeCardRows,
  activeScenarioCount,
  type CheatsheetRow,
  DEFAULT_SCENARIOS,
  hasActiveCard,
  levelId,
  levelIndex,
  missingScenarioLayers,
  type Rig,
} from "@learn-rig/contract";
import { scopedTaskId } from "../ids/slug.js";
import type { TaskPlan } from "../ops/types.js";

export interface CardRow extends Pick<CheatsheetRow, "term" | "text" | "cite"> {
  readonly id: string;
  readonly level: string;
}

export interface CardsTask {
  readonly what: "cards";
  readonly node: string;
  readonly rows: readonly CardRow[];
}

export interface ScenariosTask {
  readonly what: "scenarios";
  readonly node: string;
  readonly track: string;
  readonly add: number;
}

export type AssessTask = CardsTask | ScenariosTask;

export interface AssessPlan {
  readonly tasks: readonly TaskPlan[];
  readonly skipped: readonly { node: string; reason: string; code: string }[];
}

export function activeTracks(rig: Rig) {
  return rig.curriculum?.tracks.filter((track) => !track.retired) ?? [];
}

export function checkAssessArgs(args: AssessArgs, rig: Rig | undefined): string[] {
  if (rig === undefined) return [];
  if (args.level !== undefined && rig.manifest.levels[levelIndex(args.level) ?? -1] === undefined) {
    return [`level ${args.level} is not declared in rig.yaml`];
  }
  const tracks = activeTracks(rig);
  const problems = (args.tracks ?? [])
    .filter((id) => !tracks.some((track) => track.id === id))
    .map((id) => `unknown or retired track "${id}"`);
  if (problems.length > 0) return problems;
  if (args.node !== undefined) {
    const node = tracks
      .flatMap(({ nodes }) => nodes)
      .find((node) => !node.retired && node.id === args.node);
    if (node === undefined) return [`unknown or retired node "${args.node}"`];
    if (args.what === "cards" && node.role === "boss")
      return ["boss nodes get scenarios from rig assess"];
    if (args.what === "scenarios" && node.role !== "boss")
      return ["choose a boss node for scenarios"];
  }
  const kind = args.what === "cards" ? "flashcard" : "scenario";
  if (!Object.hasOwn(rig.manifest.kinds, kind) && planAssess(rig, args).tasks.length > 0) {
    return [`declare ${kind}: ^1.0.0 under kinds in rig.yaml before generating ${args.what}`];
  }
  return [];
}

export function planAssess(rig: Rig, args: AssessArgs): AssessPlan {
  return args.what === "cards" ? planCards(rig, args) : planScenarios(rig, args);
}

export function planScenarios(rig: Rig, args: AssessArgs): AssessPlan {
  const tasks: TaskPlan[] = [];
  const skipped: { node: string; reason: string; code: string }[] = [];
  const level = args.level ?? "L0";
  for (const track of activeTracks(rig)) {
    if (args.tracks !== undefined && !args.tracks.includes(track.id)) continue;
    const boss = track.nodes.find(
      ({ id, role, retired }) =>
        !retired && role === "boss" && (args.node === undefined || args.node === id),
    );
    if (boss === undefined) continue;
    const count = activeScenarioCount(rig.content.get(boss.id));
    const add = (args.count ?? DEFAULT_SCENARIOS) - count;
    const missing = missingScenarioLayers(rig, track, level);
    if (add <= 0 || missing.length > 0) {
      const reason =
        add <= 0
          ? `already has ${count} scenarios`
          : `write ${level} for ${missing.join(", ")} first`;
      skipped.push({ node: boss.id, reason, code: add <= 0 ? "complete" : "needs_lessons" });
      continue;
    }
    const data: ScenariosTask = { what: "scenarios", node: boss.id, track: track.id, add };
    tasks.push({
      id: scopedTaskId("scenarios", boss.id, tasks.length + 1),
      scope: `node:${boss.id}/scenarios`,
      nodes: [boss.id],
      data,
    });
  }
  return { tasks: tasks.slice(0, args.limit), skipped };
}

export function planCards(rig: Rig, args: AssessArgs): AssessPlan {
  const tasks: TaskPlan[] = [];
  const skipped: { node: string; reason: string; code: string }[] = [];
  for (const track of activeTracks(rig)) {
    if (args.tracks !== undefined && !args.tracks.includes(track.id)) continue;
    for (const node of track.nodes) {
      if (
        node.retired ||
        node.role === "boss" ||
        (args.node !== undefined && args.node !== node.id)
      )
        continue;
      const content = rig.content.get(node.id);
      const existing = activeCardRows(content);
      const rows: CardRow[] = [];
      let withoutId = 0;
      let sheets = 0;
      for (const layer of content?.layers ?? []) {
        const level = levelId(layer.level);
        if (args.level !== undefined && args.level !== level) continue;
        for (const sheet of layer.cheatsheets) {
          sheets += 1;
          for (const { id, term, text, cite } of sheet.rows) {
            if (id === undefined) withoutId += 1;
            else if (!hasActiveCard(existing, id, level))
              rows.push({ id, term, text, cite, level });
          }
        }
      }
      if (withoutId > 0)
        skipped.push({ node: node.id, code: "missing_id", reason: `${withoutId} rows have no id` });
      if (rows.length === 0) {
        if (withoutId === 0)
          skipped.push({
            node: node.id,
            code: sheets === 0 ? "no_sheet" : "complete",
            reason: sheets === 0 ? "no cheat sheet" : "every row has a card",
          });
        continue;
      }
      const data: CardsTask = { what: "cards", node: node.id, rows };
      tasks.push({
        id: scopedTaskId("cards", node.id, tasks.length + 1),
        scope: `node:${node.id}/cards`,
        nodes: [node.id],
        data,
      });
    }
  }
  return { tasks: tasks.slice(0, args.limit), skipped };
}
