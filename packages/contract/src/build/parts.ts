import { rigCoverage } from "../coverage/coverage.js";
import { phaseStates } from "../coverage/phases.js";
import type { Rig } from "../model.js";
import { type AssessArgs, type AuthorArgs, DEFAULT_SCENARIOS } from "../ops/args.js";
import type { PhaseDef } from "../schemas/manifest.js";
import type { BuildPart, BuildTotals } from "./state.js";

export function phaseJob(
  phase: PhaseDef,
): { op: "author"; args: AuthorArgs } | { op: "assess"; args: AssessArgs } | { problem: string } {
  const { what, level, tracks, bridgesOnly } = phase.args;
  const common = { phase: phase.id, ...(tracks ? { tracks } : {}) };
  if (phase.op === "assess")
    return what
      ? { op: "assess", args: { ...common, what, ...(level ? { level } : {}) } }
      : { problem: `phase "${phase.id}" names no what; fix rig.yaml` };
  return level
    ? {
        op: "author",
        args: { ...common, level, bridgesOnly: bridgesOnly ?? false, regenerate: false },
      }
    : { problem: `phase "${phase.id}" names no level; fix rig.yaml` };
}

export function buildParts(rig: Rig, options: { availableOps: Iterable<string> }): BuildPart[] {
  return phaseStates(rig, rigCoverage(rig), options).map(
    ({ id, title, op, args, state, done, total }, i, all) => ({
      id,
      title,
      op,
      state,
      done,
      total,
      index: i + 1,
      of: all.length,
      unit:
        op === "author"
          ? args.bridgesOnly
            ? "bridge"
            : "lesson"
          : args.what === "cards"
            ? "card"
            : "challenge",
    }),
  );
}

/** Count a covered cell once even when several parts or attempts cover it. */
export function buildTotals(rig: Rig): BuildTotals {
  const coverage = rigCoverage(rig);
  const lessons = new Map<string, boolean>();
  const challenges = new Map<string, boolean>();
  for (const { op, args } of rig.manifest.phases) {
    for (const track of coverage.tracks) {
      if (args.tracks && !args.tracks.includes(track.id)) continue;
      for (const node of track.nodes) {
        if (op === "assess" && args.what === "scenarios" && node.scenarios !== undefined)
          challenges.set(node.id, node.scenarios >= DEFAULT_SCENARIOS);
        if (op !== "author" || args.bridgesOnly || !args.level) continue;
        const cell = node.levels[args.level];
        if (cell && cell !== "n/a")
          lessons.set(`${node.id}/${args.level}`, cell === "draft" || cell === "reviewed");
      }
    }
  }
  const total = (cells: Map<string, boolean>) => ({
    done: [...cells.values()].filter(Boolean).length,
    total: cells.size,
  });
  return { lessons: total(lessons), challenges: total(challenges) };
}
