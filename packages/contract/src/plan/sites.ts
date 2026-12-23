import { lessonTopics } from "../curriculum/planned.js";
import { hostAllowed } from "../gates/source-policy.js";
import { hostnameSchema } from "../ids.js";
import type { Rig } from "../model.js";

/**
 * The sites a course may read (FEAT-025). A site is a host name; an entry covers that host and
 * every host below it, never a parent or a sibling. `www` is not special. A blocked entry beats
 * an approved one, whichever is narrower.
 */

const INVALID = "must be a site such as `www.example.org`";

/** Takes the site from a host name or an https address: lower case, without a trailing dot. */
export function siteFromInput(
  text: string,
): { readonly site: string } | { readonly problem: string } {
  const input = text.trim();
  let host = input;
  if (input.includes("://")) {
    if (!URL.canParse(input)) {
      return { problem: INVALID };
    }
    const url = new URL(input);
    if (url.protocol !== "https:") {
      return { problem: "must be a site or an https address" };
    }
    host = url.hostname;
  }
  const site = host.toLowerCase().replace(/\.$/, "");
  return hostnameSchema.safeParse(site).success ? { site } : { problem: INVALID };
}

/** The site of a web address, or undefined when the text is not an address. */
export function siteOf(url: string): string | undefined {
  return URL.canParse(url) ? new URL(url).hostname.replace(/\.$/, "") : undefined;
}

/** True when a course may read a host: something approves it and nothing blocks it. */
export function siteAllowed(
  host: string,
  {
    domains,
    blocked,
  }: { readonly domains: readonly string[]; readonly blocked: readonly string[] },
): boolean {
  return hostAllowed(host, domains) && !hostAllowed(host, blocked);
}

/** The sites the learner blocked: the sites to avoid in `research.yaml`. */
export function blockedSites(rig: Pick<Rig, "research"> | undefined): readonly string[] {
  return rig?.research?.avoid ?? [];
}

/** The hosts of the pages planned for lessons, each with the topics that use it. */
export function plannedHosts(
  rig: Pick<Rig, "curriculum" | "content">,
): Map<string, ReadonlySet<string>> {
  const out = new Map<string, Set<string>>();
  for (const { node } of lessonTopics(rig.curriculum)) {
    for (const { via } of rig.content.get(node.id)?.planned ?? []) {
      const host = via.type === "web" ? siteOf(via.url) : undefined;
      if (host !== undefined) {
        out.set(host, (out.get(host) ?? new Set()).add(node.id));
      }
    }
  }
  return out;
}

export interface WaitingSite {
  readonly site: string;
  /** Ids of the topics with pages there. */
  readonly topics: readonly string[];
}

/** Sites of planned pages the course may not read yet: `rig approve` allows them. */
export function waitingSites(rig: Rig): WaitingSite[] {
  const allowed = { domains: rig.manifest.sourcePolicy.web.domains, blocked: blockedSites(rig) };
  return [...plannedHosts(rig)]
    .filter(([site]) => !siteAllowed(site, allowed))
    .map(([site, topics]) => ({ site, topics: [...topics] }))
    .sort((a, b) => (a.site < b.site ? -1 : 1));
}

export interface ApprovedSites {
  /** The approved sites after approval: the ones already there first, new ones sorted. */
  readonly sites: readonly string[];
  readonly added: readonly string[];
  /** Hosts in use that can't be approved, because they are no site names. */
  readonly problems: readonly string[];
}

/**
 * The sites approving the course gives it: the ones it already has, and the host of every planned
 * page, web source record and starting page, without the ones a blocked site covers. Every host
 * is listed, also when another entry covers it, because an agent's own web tool may match only
 * the exact host.
 */
export function approvedSitesFor(rig: Rig): ApprovedSites {
  const blocked = blockedSites(rig);
  const current = rig.manifest.sourcePolicy.web.domains;
  const urls = [
    ...[...rig.content.values()].flatMap(({ sources }) =>
      sources.flatMap(({ via }) => (via.type === "web" ? [via.url] : [])),
    ),
    ...(rig.manifest.startPages ?? []),
  ];
  const used = new Set([...plannedHosts(rig).keys(), ...urls.flatMap((url) => siteOf(url) ?? [])]);
  const added = [...used]
    .filter((host) => !current.includes(host) && !hostAllowed(host, blocked))
    .sort();
  const valid = added.filter((host) => hostnameSchema.safeParse(host).success);
  return {
    sites: [...current.filter((host) => !hostAllowed(host, blocked)), ...valid],
    added: valid,
    problems: added.filter((host) => !valid.includes(host)),
  };
}
