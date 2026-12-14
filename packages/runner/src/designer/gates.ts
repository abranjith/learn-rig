import {
  CURRICULUM_FILE,
  type Diagnostic,
  error,
  RIG_MANIFEST_FILE,
  type Rig,
} from "@learn-rig/contract";

/**
 * The Designer's own gates (FEAT-005): shape rules for a proposed rig that the contract does
 * not require of every rig. Their errors go back to the agent for a retry. Pure.
 *
 * - `designer.track.order`: a track's overview is its first active node and its boss the last;
 * - `designer.summary.missing`: every active concept node has a summary;
 * - `designer.levels.budget`: word budgets do not decrease with depth;
 * - `designer.phases.first`: the first phase authors L0.
 */
export function designerGates(rig: Rig): Diagnostic[] {
  return [...designerCurriculumGates(rig), ...designerManifestGates(rig)];
}

/** The curriculum rules: track order and summaries (also checked on an applied change set). */
export function designerCurriculumGates(rig: Rig): Diagnostic[] {
  const out: Diagnostic[] = [];
  const line = (file: string, path: readonly (string | number)[]) => rig.locate(file, path);

  for (const [t, track] of (rig.curriculum?.tracks ?? []).entries()) {
    if (track.retired) {
      continue;
    }
    const active = track.nodes
      .map((node, index) => ({ node, index }))
      .filter((entry) => !entry.node.retired);
    const first = active[0];
    const last = active[active.length - 1];
    if (first !== undefined && first.node.role !== "overview") {
      out.push(
        error(
          "designer.track.order",
          CURRICULUM_FILE,
          `tracks[${t}].nodes[${first.index}]`,
          `track \`${track.id}\` must start with its overview node (role: overview); it starts with \`${first.node.id}\``,
          line(CURRICULUM_FILE, ["tracks", t, "nodes", first.index]),
        ),
      );
    }
    if (last !== undefined && last.node.role !== "boss") {
      out.push(
        error(
          "designer.track.order",
          CURRICULUM_FILE,
          `tracks[${t}].nodes[${last.index}]`,
          `track \`${track.id}\` must end with its boss node (role: boss); it ends with \`${last.node.id}\``,
          line(CURRICULUM_FILE, ["tracks", t, "nodes", last.index]),
        ),
      );
    }
    for (const { node, index } of active) {
      if (node.role === "concept" && node.summary === undefined) {
        out.push(
          error(
            "designer.summary.missing",
            CURRICULUM_FILE,
            `tracks[${t}].nodes[${index}].summary`,
            `node \`${node.id}\` needs a short summary (one or two sentences on what it teaches)`,
            line(CURRICULUM_FILE, ["tracks", t, "nodes", index]),
          ),
        );
      }
    }
  }

  return out;
}

/** The profile rules: growing word budgets and a phase plan that starts at L0. */
export function designerManifestGates(rig: Rig): Diagnostic[] {
  const out: Diagnostic[] = [];
  const line = (file: string, path: readonly (string | number)[]) => rig.locate(file, path);
  const levels = rig.manifest.levels;
  for (let i = 1; i < levels.length; i++) {
    const previous = levels[i - 1];
    const level = levels[i];
    if (previous !== undefined && level !== undefined && level.wordBudget < previous.wordBudget) {
      out.push(
        error(
          "designer.levels.budget",
          RIG_MANIFEST_FILE,
          `levels[${i}].wordBudget`,
          `L${i} has a word budget of ${level.wordBudget}, less than L${i - 1}'s ${previous.wordBudget}; budgets grow with depth`,
          line(RIG_MANIFEST_FILE, ["levels", i, "wordBudget"]),
        ),
      );
    }
  }

  const phase = rig.manifest.phases[0];
  if (phase === undefined || phase.op !== "author" || phase.args.level !== "L0") {
    out.push(
      error(
        "designer.phases.first",
        RIG_MANIFEST_FILE,
        phase === undefined ? "phases" : "phases[0]",
        "the phase plan must start with an `author` phase at L0 (args: { level: L0 }) covering every track",
        line(RIG_MANIFEST_FILE, phase === undefined ? ["phases"] : ["phases", 0]),
      ),
    );
  }
  return out;
}
