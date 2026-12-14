import {
  type Change,
  type Curriculum,
  curriculumOutline,
  describeChange,
  type KindProposal,
} from "@learn-rig/contract";
import { createTwoFilesPatch } from "diff";

/**
 * Plain-text views of a curriculum for the terminal (FEAT-005): the outline, a change set's
 * change list and a unified diff of `curriculum.yaml`. The text builders live in the contract,
 * so the shell can show the same thing later.
 */

/** The outline, indented by two spaces under a heading. */
export function formatOutline(curriculum: Curriculum, heading = "Topic list"): string {
  const outline = curriculumOutline(curriculum)
    .split("\n")
    .map((line) => `  ${line}`)
    .join("\n");
  return `${heading} (${curriculum.status}):\n${outline}\n`;
}

/** One line per change, indented. */
export function formatChanges(changes: readonly Change[]): string {
  return `${changes.map((change) => `  ${describeChange(change)}`).join("\n")}\n`;
}

/** A unified diff (three lines of context) between two versions of a file; "" when equal. */
export function unifiedDiff(path: string, before: string, after: string): string {
  if (before === after) {
    return "";
  }
  return createTwoFilesPatch(`a/${path}`, `b/${path}`, before, after, undefined, undefined, {
    context: 3,
  });
}

/** Kind proposals still waiting for a decision, with where they are decided. */
export function formatProposals(proposals: readonly KindProposal[]): string {
  const open = proposals.filter((proposal) => proposal.meta?.status === "proposed");
  if (open.length === 0) {
    return "";
  }
  const lines = open.map((proposal) =>
    `  ${proposal.file}: ${proposal.meta?.title ?? ""}`.trimEnd(),
  );
  return `Kind proposals (reviewed as spec-lite features in learn-rig's own repository, not by learn-rig):\n${lines.join("\n")}\n`;
}
