import { type Diagnostic, sortDiagnostics } from "./diagnostics.js";
import { bridgesGate } from "./gates/bridges.js";
import { budgetsGate } from "./gates/budgets.js";
import { calibrationGate } from "./gates/calibration.js";
import { citationsGate } from "./gates/citations.js";
import type { Gate, GateContext } from "./gates/context.js";
import { idStabilityGate } from "./gates/id-stability.js";
import { kindsGate } from "./gates/kinds.js";
import { layerShapeGate } from "./gates/layer-shape.js";
import { linksGate } from "./gates/links.js";
import { manifestGate } from "./gates/manifest.js";
import { plannedGate } from "./gates/planned.js";
import { practiceGate } from "./gates/practice.js";
import { proposalsGate } from "./gates/proposals.js";
import { sourcePolicyGate } from "./gates/source-policy.js";
import { sourcesGate } from "./gates/sources.js";
import { structureGate } from "./gates/structure.js";
import type { Rig } from "./model.js";

/** Every gate `validateRig` runs, in order. The id-stability gate runs when `previous` is given. */
export const GATES: readonly (readonly [string, Gate])[] = [
  ["manifest", manifestGate],
  ["structure", structureGate],
  ["kinds", kindsGate],
  ["layer-shape", layerShapeGate],
  ["practice", practiceGate],
  ["calibration", calibrationGate],
  ["sources", sourcesGate],
  ["planned", plannedGate],
  ["bridges", bridgesGate],
  ["citations", citationsGate],
  ["source-policy", sourcePolicyGate],
  ["budgets", budgetsGate],
  ["links", linksGate],
  ["proposals", proposalsGate],
];

/**
 * Runs every validation gate on a loaded rig and returns sorted diagnostics. Pure: no I/O.
 * Combine with `loadRig`'s own diagnostics for the full picture.
 */
export function validateRig(rig: Rig, context: GateContext = {}): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [, gate] of GATES) {
    out.push(...gate(rig, context));
  }
  if (context.previous !== undefined) {
    out.push(...idStabilityGate(rig, context.previous));
  }
  return sortDiagnostics(out);
}
