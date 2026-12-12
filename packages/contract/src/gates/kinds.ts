import semver from "semver";
import { type Diagnostic, error } from "../diagnostics.js";
import { KIND_REGISTRY } from "../kinds/registry.js";
import { RIG_MANIFEST_FILE } from "../version.js";
import type { Gate } from "./context.js";

/** Declared kinds must exist and match; non-core kinds used in content must be declared. */
export const kindsGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const declared = rig.manifest.kinds;
  for (const [id, range] of Object.entries(declared)) {
    const kind = KIND_REGISTRY.get(id);
    const line = rig.locate(RIG_MANIFEST_FILE, ["kinds", id]);
    if (kind === undefined) {
      out.push(
        error(
          "kind.unknown",
          RIG_MANIFEST_FILE,
          `kinds.${id}`,
          `unknown kind \`${id}\`; new kinds are added only by reviewed code changes (write a kind proposal in proposals/)`,
          line,
        ),
      );
    } else if (!semver.satisfies(kind.version, range)) {
      out.push(
        error(
          "kind.version.unsupported",
          RIG_MANIFEST_FILE,
          `kinds.${id}`,
          `the rig needs \`${id}\` ${range}; this learn-rig has ${kind.version}`,
          line,
        ),
      );
    }
  }
  const reported = new Set<string>();
  const check = (kindId: string, file: string, field: string, line: number | undefined) => {
    const kind = KIND_REGISTRY.get(kindId);
    if (kind === undefined || kind.core || kindId in declared || reported.has(kindId)) {
      return;
    }
    reported.add(kindId);
    out.push(
      error(
        "kind.undeclared",
        file,
        field,
        `kind \`${kindId}\` is used but not declared; add \`${kindId}: ^${kind.version}\` under \`kinds\` in ${RIG_MANIFEST_FILE}`,
        line,
      ),
    );
  };
  for (const content of rig.content.values()) {
    for (const layer of content.layers) {
      for (const [kindId, line] of layer.kindsUsed) {
        check(kindId, layer.file, kindId, line);
      }
    }
    for (const item of content.practice) {
      check(
        item.kind,
        item.file,
        `items[${item.index}].kind`,
        rig.locate(item.file, ["items", item.index, "kind"]),
      );
    }
  }
  return out;
};
