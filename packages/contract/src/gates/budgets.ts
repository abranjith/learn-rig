import { type Diagnostic, error } from "../diagnostics.js";
import type { Gate } from "./context.js";

/** Each layer stays within its level's word budget from the profile. */
export const budgetsGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  for (const content of rig.content.values()) {
    for (const layer of content.layers) {
      const level = rig.manifest.levels[layer.level];
      if (level !== undefined && layer.wordCount > level.wordBudget) {
        out.push(
          error(
            "layer.budget.exceeded",
            layer.file,
            "(body)",
            `the layer has ${layer.wordCount} words; the L${layer.level} budget is ${level.wordBudget}`,
          ),
        );
      }
    }
  }
  return out;
};
