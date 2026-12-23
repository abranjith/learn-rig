/**
 * Commit trailers (plan §7). The runner writes the trailer block itself (no `--trailer`, so any
 * git ≥ 2.30 works) and reads it back with `git log --format=%(trailers:…)`.
 */

/** Every trailer key the runner writes, in the order it writes them. */
export const TRAILER_KEYS = [
  "Rig-Op",
  "Rig-Op-Version",
  "Rig-Job",
  "Rig-Parent",
  "Rig-Scope",
  "Rig-Agent",
  "Rig-Agent-Version",
  "Rig-Model",
  "Rig-Reverts",
] as const;
export type TrailerKey = (typeof TRAILER_KEYS)[number];
export type Trailers = Partial<Record<TrailerKey, string>>;

/** A trailer value that cannot be written on one line. */
export class TrailerError extends Error {
  override readonly name = "TrailerError";
}

/** Formats trailers in the fixed order, one `Key: value` per line. Refuses multi-line values. */
export function formatTrailers(trailers: Trailers): string {
  const lines: string[] = [];
  for (const key of TRAILER_KEYS) {
    const value = trailers[key];
    if (value === undefined) {
      continue;
    }
    if (/[\r\n]/.test(value) || value.trim() === "") {
      throw new TrailerError(`trailer ${key} must be a non-empty single line`);
    }
    lines.push(`${key}: ${value.trim()}`);
  }
  return lines.join("\n");
}

/** A commit message: the subject, a blank line, then the trailer block. */
export function formatCommitMessage(subject: string, trailers: Trailers): string {
  const firstLine = subject.split(/\r?\n/)[0]?.trim() ?? "";
  if (firstLine === "") {
    throw new TrailerError("the commit subject must not be empty");
  }
  const block = formatTrailers(trailers);
  return block === "" ? `${firstLine}\n` : `${firstLine}\n\n${block}\n`;
}

/** Reads the Rig-* trailers from a trailer block (`%(trailers:only,unfold)` output). */
export function parseTrailers(block: string): Trailers {
  const out: Trailers = {};
  for (const line of block.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (match?.[1] === undefined || match[2] === undefined) {
      continue;
    }
    const key = TRAILER_KEYS.find((known) => known.toLowerCase() === match[1]?.toLowerCase());
    if (key !== undefined && out[key] === undefined) {
      out[key] = match[2].trim();
    }
  }
  return out;
}
