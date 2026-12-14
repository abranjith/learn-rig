import semver from "semver";
import { type Diagnostic, error } from "../diagnostics.js";
import { levelIndex } from "../ids.js";
import { FIELD_SINCE, RIG_MANIFEST_FILE } from "../version.js";
import type { Gate } from "./context.js";
import { hostAllowed } from "./source-policy.js";

/**
 * Starting pages (Rig Contract 1.1): each host is an allowed web domain (`startPage.domain`),
 * and a rig that sets them declares a contract range without 1.0.x (`manifest.contract.feature`).
 */
function startPagesRules(rig: Parameters<Gate>[0]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const pages = rig.manifest.startPages ?? [];
  const at = (path: (string | number)[]) => rig.locate(RIG_MANIFEST_FILE, path);
  for (const [index, page] of pages.entries()) {
    let host = "";
    try {
      host = new URL(page).hostname;
    } catch {
      continue;
    }
    if (!hostAllowed(host, rig.manifest.sourcePolicy.web.domains)) {
      out.push(
        error(
          "startPage.domain",
          RIG_MANIFEST_FILE,
          `startPages[${index}]`,
          `the starting page's host \`${host}\` is not one of the source policy's web domains`,
          at(["startPages", index]),
        ),
      );
    }
  }
  const since = FIELD_SINCE.startPages ?? "1.1.0";
  const range = rig.manifest.contract;
  if (
    pages.length > 0 &&
    semver.validRange(range) !== null &&
    semver.intersects(range, `<${since}`)
  ) {
    out.push(
      error(
        "manifest.contract.feature",
        RIG_MANIFEST_FILE,
        "contract",
        `\`startPages\` needs Rig Contract ${since}; declare a range such as \`^${since}\` (\`${range}\` also admits older versions that do not know the field)`,
        at(["contract"]),
      ),
    );
  }
  return out;
}

/** Cross-field rules of `rig.yaml`: unique bridge and phase ids, phases that point at real things. */
export const manifestGate: Gate = (rig) => {
  const out: Diagnostic[] = [...startPagesRules(rig)];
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
