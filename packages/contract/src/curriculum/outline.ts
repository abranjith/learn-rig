import type { Change } from "../schemas/change-set.js";
import type { Curriculum } from "../schemas/curriculum.js";

/**
 * Plain-text views of a curriculum, shared by the CLI (FEAT-005) and later the shell (FEAT-009).
 * Pure: they only format.
 */

/**
 * An indented outline: each track, then its nodes with their role, summary and prerequisites.
 * Retired tracks and nodes are marked `[retired]`.
 */
export function curriculumOutline(curriculum: Curriculum, text = (value: string) => value): string {
  const lines: string[] = [];
  for (const track of curriculum.tracks) {
    lines.push(`${text(track.title)} (${track.id})${track.retired ? " [retired]" : ""}`);
    if (track.summary !== undefined) {
      lines.push(`  ${text(track.summary)}`);
    }
    for (const node of track.nodes) {
      const marks = [node.role === "concept" ? "" : node.role, node.retired ? "retired" : ""]
        .filter((mark) => mark !== "")
        .map((mark) => ` [${mark}]`)
        .join("");
      lines.push(`  - ${text(node.title)} (${node.id})${marks}`);
      if (node.summary !== undefined) {
        lines.push(`      ${text(node.summary)}`);
      }
      if (node.requires.length > 0) {
        lines.push(`      requires: ${node.requires.join(", ")}`);
      }
    }
  }
  return lines.join("\n");
}

/** One line describing a change of a change set, such as `~ rename a → b`. */
export function describeChange(change: Change): string {
  switch (change.type) {
    case "add":
      return `+ add "${change.node.title}" (${change.node.id}) to ${change.track}${
        change.after === undefined ? "" : ` after ${change.after}`
      }`;
    case "retire":
      return `- retire ${change.id}`;
    case "rename":
      return `~ rename ${change.id} → ${change.newId}${
        change.title === undefined ? "" : ` ("${change.title}")`
      }`;
    case "move":
      return `↷ move ${change.id} to ${change.toTrack}${
        change.after === undefined ? "" : ` after ${change.after}`
      }`;
    case "reorder":
      return `⇅ reorder ${change.track}: ${change.order.join(", ")}`;
    case "requires":
      return `→ ${change.id} requires ${
        change.requires.length === 0 ? "nothing" : change.requires.join(", ")
      }`;
    case "add-track": {
      const { track, afterTrack } = change;
      const topics = track.nodes.length === 1 ? "1 topic" : `${track.nodes.length} topics`;
      return `+ add chapter "${track.title}" (${track.id}) with ${topics}${
        afterTrack === undefined ? "" : ` after ${afterTrack}`
      }`;
    }
    case "add-phase":
      return `+ add part "${change.phase.title}" (${change.phase.id})`;
  }
}
