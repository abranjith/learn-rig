import type { RigCoverage } from "../coverage/coverage.js";
import type { LoggedRequest } from "../curriculum/site-requests.js";
import { DEFAULT_SCENARIOS } from "../ops/args.js";
import type { BuildProblem } from "./state.js";

/** What the latest build couldn't write and is still missing (FEAT-026). */
export interface Unwritten extends BuildProblem {
  /** `skipped` when it waits for another lesson. */
  readonly outcome: "failed" | "skipped";
}

function isMissing({ node: id, level, scope }: BuildProblem, coverage: RigCoverage): boolean {
  const node = coverage.tracks.flatMap(({ nodes }) => nodes).find((entry) => entry.id === id);
  if (node === undefined) return false;
  if (node.role === "boss") return (node.scenarios ?? 0) < DEFAULT_SCENARIOS;
  if (scope.endsWith("/bridges")) return Object.values(node.bridges).includes("none");
  if (level !== undefined && scope.endsWith(`/${level}`)) return node.levels[level] === "none";
  return node.cards !== undefined && node.cards.carded < node.cards.rows;
}

/** Leaves out what was written since, and topics that are gone or not in this coverage. */
export function unwrittenLessons(
  latest:
    | { readonly failed: readonly BuildProblem[]; readonly skipped: readonly BuildProblem[] }
    | undefined,
  coverage: RigCoverage,
): Unwritten[] {
  if (latest === undefined) return [];
  const { failed, skipped } = latest;
  return [
    ...failed.map((problem) => ({ ...problem, outcome: "failed" as const })),
    ...skipped.map((problem) => ({ ...problem, outcome: "skipped" as const })),
  ].filter((problem) => isMissing(problem, coverage));
}

/** What lessons that could not be written asked for; their files don't exist, so only logs know. */
export function loggedRequests(problems: readonly BuildProblem[]): LoggedRequest[] {
  return problems.flatMap(({ node, level, siteRequests = [] }) =>
    level === undefined ? [] : siteRequests.map((request) => ({ node, depth: level, ...request })),
  );
}
