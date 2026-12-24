import {
  type CoursePlan,
  coursePlan,
  courseUpdate,
  levelId,
  loadRig,
  type Manifest,
  type Rig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { formatPlan } from "./plan-print.js";
import { formatUpdate } from "./update-print.js";

/** What several commands print about a course as it is on disk. */

/** Loads the rig in a folder as it is on disk; undefined when it does not load. */
export async function loadRigAt(rigDir: string): Promise<Rig | undefined> {
  try {
    return (await loadRig(await createFsReader(rigDir))).rig;
  } catch {
    return undefined;
  }
}

/** One line on the levels: label and word budget of each. */
export function levelsLine(manifest: Manifest): string {
  return `Levels: ${manifest.levels
    .map((level, index) => `L${index} ${level.label} (${level.wordBudget} words)`)
    .join(", ")}`;
}

/** The plan as text, with the changes that wait for approval. */
export function planText(rig: Rig, rigArg: string, plan: CoursePlan = coursePlan(rig)): string {
  const labels = new Map([
    ...rig.manifest.levels.map(({ label }, index) => [levelId(index), label] as const),
    ...rig.manifest.bridges.map(({ id, label }) => [id, label] as const),
  ]);
  const update = courseUpdate(rig);
  return `${formatPlan(plan, rigArg, labels)}${update === null ? "" : `\n${formatUpdate(update, rig, rigArg)}`}`;
}
