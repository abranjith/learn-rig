import { levelId, levelIndex } from "../ids.js";
import type { Rig } from "../model.js";
import type { PhaseDef } from "../schemas/manifest.js";
import type { Cell, RigCoverage } from "./coverage.js";

export interface PhaseState extends PhaseDef {
  state: "done" | "partial" | "pending" | "waiting" | "unsupported";
  done: number;
  total: number;
  waiting: number;
  reason?: string;
}

function written(cell: Cell | undefined): boolean {
  return cell === "draft" || cell === "reviewed";
}

function authorState(phase: PhaseDef, coverage: RigCoverage): PhaseState {
  const level = phase.args.level;
  const index = level === undefined ? undefined : levelIndex(level);
  if (
    level === undefined ||
    index === undefined ||
    !coverage.levels.some(({ id }) => id === level)
  ) {
    const reason = level === undefined ? "phase names no level" : `level ${level} is not declared`;
    return { ...phase, state: "pending", done: 0, total: 0, waiting: 0, reason };
  }
  const lower = index === 0 ? undefined : levelId(index - 1);
  let total = 0;
  let done = 0;
  let waiting = 0;
  for (const track of coverage.tracks) {
    if (phase.args.tracks !== undefined && !phase.args.tracks.includes(track.id)) continue;
    for (const node of track.nodes) {
      const cell = node.levels[level];
      if (phase.args.bridgesOnly === true) {
        if (node.role !== "concept" || !written(cell)) continue;
        for (const { id } of coverage.bridges) {
          total += 1;
          if (written(node.bridges[id]) && (node.bridgeQuestions[id]?.[level] ?? 0) > 0) done += 1;
        }
      } else if (cell !== "n/a") {
        total += 1;
        if (written(cell)) done += 1;
        else if (lower !== undefined && !written(node.levels[lower])) waiting += 1;
      }
    }
  }
  if (done === total) return { ...phase, state: "done", done, total, waiting };
  if (waiting === total - done) {
    return { ...phase, state: "waiting", done, total, waiting, reason: `waiting for ${lower}` };
  }
  return { ...phase, state: done > 0 ? "partial" : "pending", done, total, waiting };
}

/** Phase progress is derived in manifest order, independent of the runner. */
export function phaseStates(
  rig: Rig,
  coverage: RigCoverage,
  { availableOps }: { availableOps: Iterable<string> },
): PhaseState[] {
  const supported = new Set(availableOps);
  return rig.manifest.phases.map((phase) => {
    if (!supported.has(phase.op)) {
      return {
        ...phase,
        state: "unsupported",
        done: 0,
        total: 0,
        waiting: 0,
        reason: `needs rig ${phase.op}`,
      };
    }
    return phase.op === "author"
      ? authorState(phase, coverage)
      : { ...phase, state: "pending", done: 0, total: 0, waiting: 0 };
  });
}

export function nextPhase(states: readonly PhaseState[]): PhaseState | undefined {
  return states.find((phase) => phase.state !== "done");
}
