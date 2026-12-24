import semver from "semver";
import { type Diagnostic, error } from "../diagnostics.js";
import { levelIndex } from "../ids.js";
import { usesUpdateFeatures } from "../schemas/change-set.js";
import { FIELD_SINCE, RESEARCH_FILE, RIG_MANIFEST_FILE } from "../version.js";
import type { Gate } from "./context.js";
import { hostAllowed } from "./source-policy.js";

/**
 * Starting pages (Rig Contract 1.1): each host is an allowed web domain (`startPage.domain`) and
 * not on a blocked site (`startPage.blocked`).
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
    if (hostAllowed(host, rig.research?.avoid ?? [])) {
      out.push(
        error(
          "startPage.blocked",
          RIG_MANIFEST_FILE,
          `startPages[${index}]`,
          `the starting page's host \`${host}\` is blocked for this course`,
          at(["startPages", index]),
        ),
      );
    } else if (!hostAllowed(host, rig.manifest.sourcePolicy.web.domains)) {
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
  return out;
}

/** True when a contract range leaves out every version older than `since`. */
export function rangeExcludesBefore(range: string, since: string): boolean {
  return semver.validRange(range) !== null && !semver.intersects(range, `<${since}`);
}

const FEATURE_NEEDS: Readonly<Record<keyof typeof FIELD_SINCE, string>> = {
  startPages: "`startPages` needs",
  planned: "`planned` in a topic's sources.yaml needs",
  requests: "`requests` in a topic's sources.yaml needs",
  research: `\`${RESEARCH_FILE}\` needs`,
  update: "`pendingChangeSet` uses new chapters, parts, sources or sites, which need",
};

/** A rig that uses a later addition declares a range that excludes the versions before it. */
function contractRangeRules(rig: Parameters<Gate>[0]): Diagnostic[] {
  const range = rig.manifest.contract;
  const used = (field: keyof typeof FIELD_SINCE) => {
    if (field === "startPages") return (rig.manifest.startPages ?? []).length > 0;
    if (field === "update") return usesUpdateFeatures(rig.curriculum);
    return rig.researchFields.has(field);
  };
  return (Object.keys(FIELD_SINCE) as (keyof typeof FIELD_SINCE)[])
    .filter((field) => used(field) && !rangeExcludesBefore(range, FIELD_SINCE[field]))
    .map((field) =>
      error(
        "manifest.contract.feature",
        RIG_MANIFEST_FILE,
        "contract",
        `${FEATURE_NEEDS[field]} Rig Contract ${FIELD_SINCE[field]}; declare a range such as \`^${FIELD_SINCE[field]}\` (\`${range}\` also admits older versions that do not know it)`,
        rig.locate(RIG_MANIFEST_FILE, ["contract"]),
      ),
    );
}

/** Cross-field rules of `rig.yaml`: unique bridge and phase ids, phases that point at real things. */
export const manifestGate: Gate = (rig) => {
  const out: Diagnostic[] = [...startPagesRules(rig), ...contractRangeRules(rig)];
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
