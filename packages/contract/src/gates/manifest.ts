import { type Diagnostic, error } from "../diagnostics.js";
import { levelIndex } from "../ids.js";
import { RIG_MANIFEST_FILE } from "../version.js";
import type { Gate } from "./context.js";

/** Cross-field rules of `rig.yaml`: unique bridge and phase ids, phases that point at real things. */
export const manifestGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const { manifest } = rig;
  const at = (path: (string | number)[]) => rig.locate(RIG_MANIFEST_FILE, path);
  const seenBridges = new Set<string>();
  for (const [index, bridge] of manifest.bridges.entries()) {
    if (seenBridges.has(bridge.id)) {
      out.push(
        error(
          "id.duplicate",
          RIG_MANIFEST_FILE,
          `bridges[${index}].id`,
          `bridge id \`${bridge.id}\` is declared twice`,
          at(["bridges", index, "id"]),
        ),
      );
    }
    seenBridges.add(bridge.id);
  }
  const trackIds = new Set(rig.curriculum?.tracks.map((track) => track.id) ?? []);
  const seenPhases = new Set<string>();
  for (const [index, phase] of manifest.phases.entries()) {
    if (seenPhases.has(phase.id)) {
      out.push(
        error(
          "id.duplicate",
          RIG_MANIFEST_FILE,
          `phases[${index}].id`,
          `phase id \`${phase.id}\` is used twice`,
          at(["phases", index, "id"]),
        ),
      );
    }
    seenPhases.add(phase.id);
    const level = phase.args.level === undefined ? undefined : levelIndex(phase.args.level);
    if (level !== undefined && level >= manifest.levels.length) {
      out.push(
        error(
          "phase.level.undeclared",
          RIG_MANIFEST_FILE,
          `phases[${index}].args.level`,
          `level ${phase.args.level} is not declared in \`levels\``,
          at(["phases", index, "args", "level"]),
        ),
      );
    }
    if (rig.curriculum !== undefined) {
      for (const [t, track] of (phase.args.tracks ?? []).entries()) {
        if (!trackIds.has(track)) {
          out.push(
            error(
              "phase.track.unknown",
              RIG_MANIFEST_FILE,
              `phases[${index}].args.tracks[${t}]`,
              `track \`${track}\` is not in the curriculum`,
              at(["phases", index, "args", "tracks", t]),
            ),
          );
        }
      }
    }
  }
  return out;
};
