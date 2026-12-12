import { type Diagnostic, error, warning } from "../diagnostics.js";
import { KIND_REGISTRY } from "../kinds/registry.js";
import { PROPOSAL_SECTIONS } from "../schemas/proposal.js";
import type { Gate } from "./context.js";

/** Kind proposals are well formed, so a person can turn one into a feature spec. */
export const proposalsGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const ids = new Set<string>();
  for (const proposal of rig.proposals) {
    const name = proposal.file.slice("proposals/".length, -".md".length);
    const meta = proposal.meta;
    if (meta !== undefined) {
      if (meta.id !== name) {
        out.push(
          error(
            "proposal.id",
            proposal.file,
            "id",
            `the id \`${meta.id}\` must match the file name \`${name}\``,
            2,
          ),
        );
      }
      if (ids.has(meta.id)) {
        out.push(
          error("id.duplicate", proposal.file, "id", `proposal id \`${meta.id}\` is used twice`, 2),
        );
      }
      ids.add(meta.id);
      if (meta.status === "proposed" && KIND_REGISTRY.has(meta.id)) {
        out.push(
          warning(
            "proposal.already-registered",
            proposal.file,
            "id",
            `kind \`${meta.id}\` is already registered; mark the proposal accepted or declined`,
            2,
          ),
        );
      }
    }
    for (const section of PROPOSAL_SECTIONS) {
      if (!proposal.headings.includes(section)) {
        out.push(
          error(
            "proposal.section.missing",
            proposal.file,
            "(body)",
            `the proposal needs a \`## ${section}\` section`,
          ),
        );
      }
    }
  }
  return out;
};
