import semver from "semver";

/**
 * Claude Code versions whose flags and stream events were checked (FEAT-003 spec, D8).
 * Widening the range is a code change that must re-run `pnpm test:live`.
 */
export const CLAUDE_CODE_SUPPORTED_RANGE = ">=2.1.327 <2.2.0";

/** Reads `claude --version` output (`2.1.327 (Claude Code)`). Anything else is null. */
export function parseClaudeVersion(stdout: string): string | null {
  const match = /^(\d+\.\d+\.\d+) \(Claude Code\)\s*$/.exec(stdout);
  const version = match?.[1];
  return version !== undefined && semver.valid(version) !== null ? version : null;
}

export function isSupportedVersion(version: string): boolean {
  return semver.valid(version) !== null && semver.satisfies(version, CLAUDE_CODE_SUPPORTED_RANGE);
}
