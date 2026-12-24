import { hostAllowed } from "../gates/source-policy.js";
import type { UpdateSources } from "../schemas/change-set.js";
import { siteOf } from "./sites.js";

/** The sites a course may read and the ones it avoids, which decide what an update must add. */
export interface SiteRules {
  readonly allowed: readonly string[];
  readonly avoided: readonly string[];
}

/**
 * The sites approval must add for these sources: the host of every planned page that the course
 * doesn't allow yet. A host below another one in the list isn't repeated.
 */
export function derivedSites(sources: readonly UpdateSources[], rules: SiteRules): string[] {
  const hosts = new Set(
    sources.flatMap(({ planned }) =>
      planned.flatMap(({ via }) => (via.type === "web" ? (siteOf(via.url) ?? []) : [])),
    ),
  );
  const sites: string[] = [];
  for (const host of [...hosts].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))) {
    if (!hostAllowed(host, [...rules.allowed, ...rules.avoided, ...sites])) sites.push(host);
  }
  return sites.sort();
}

/** The sources of a set in outline order, with the sites they need. */
export function withDerivedSites(
  sources: readonly UpdateSources[],
  order: readonly string[],
  rules: SiteRules,
): { sources: UpdateSources[]; sites: string[] } {
  const place = new Map(order.map((id, index) => [id, index]));
  const sorted = sources
    .filter(({ planned }) => planned.length > 0)
    .sort((a, b) => (place.get(a.node) ?? 0) - (place.get(b.node) ?? 0));
  return { sources: sorted, sites: derivedSites(sorted, rules) };
}
