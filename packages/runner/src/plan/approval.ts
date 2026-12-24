import {
  approvedSitesFor,
  courseUpdate,
  isResearched,
  type LessonTopic,
  lessonTopics,
  type Rig,
  siteOf,
  topicsWithoutSource,
  type UpdatedCourse,
  waitingSites,
} from "@learn-rig/contract";
import type { PageToOpen } from "./open-pages.js";

/** What approving a course does to the sites it may read, and which pages must open first. */

export interface SitePlan {
  /** The allowed sites after approval. */
  readonly sites: readonly string[];
  readonly added: readonly string[];
  /** Sites in use that are no usable names, so they can't be allowed. */
  readonly problems: readonly string[];
  /** Pages that must open under `sites` before anything is written. */
  readonly pages: readonly PageToOpen[];
}

/** The planned web pages of the lesson topics, each once, with the topics that use it. */
export function plannedPages(rig: Rig): PageToOpen[] {
  const pages = new Map<string, string[]>();
  for (const { node } of lessonTopics(rig.curriculum)) {
    for (const { via } of rig.content.get(node.id)?.planned ?? []) {
      if (via.type !== "web") continue;
      const topics = pages.get(via.url) ?? [];
      if (!topics.includes(node.id)) topics.push(node.id);
      pages.set(via.url, topics);
    }
  }
  return [...pages].map(([url, topics]) => ({ url, topics }));
}

/** The sites a proposed plan gets; undefined for one that was made without research. */
export function sitesForProposed(rig: Rig): SitePlan | undefined {
  return isResearched(rig) ? { ...approvedSitesFor(rig), pages: plannedPages(rig) } : undefined;
}

/** The sites an approved course still waits for; undefined when it waits for none. */
export function sitesForApproved(rig: Rig): SitePlan | undefined {
  const waiting = new Set(waitingSites(rig).map(({ site }) => site));
  if (waiting.size === 0) return undefined;
  const pages = plannedPages(rig).filter(({ url }) => waiting.has(siteOf(url) ?? ""));
  return { ...approvedSitesFor(rig), pages };
}

/**
 * What approving the pending change set does to the sites: its own, and the ones the course waited
 * for already. Every page of the set must open, and every page on such a site.
 */
export function sitesForUpdate(
  rig: Rig,
  after: Rig,
  { renames }: Pick<UpdatedCourse, "renames">,
): SitePlan | undefined {
  const waiting = sitesForApproved(after);
  const allowed = new Set(rig.manifest.sourcePolicy.web.domains);
  const added = [
    ...after.manifest.sourcePolicy.web.domains.filter((site) => !allowed.has(site)),
    ...(waiting?.added ?? []),
  ];
  // An edit names a topic of the set by its new id, and any other by the id it still has.
  const current = new Map(renames.map(({ from, to }) => [to, from]));
  const pages = new Map<string, Set<string>>();
  const add = (url: string, topic: string) =>
    pages.set(url, (pages.get(url) ?? new Set()).add(topic));
  for (const { node, planned } of rig.curriculum?.pendingChangeSet?.sources ?? []) {
    for (const { via } of planned) if (via.type === "web") add(via.url, node);
  }
  for (const { url, topics } of waiting?.pages ?? []) {
    for (const topic of topics) {
      if (pages.get(url)?.has(topic) !== true) add(url, current.get(topic) ?? topic);
    }
  }
  if (pages.size + added.length === 0) return undefined;
  return {
    sites: waiting?.sites ?? after.manifest.sourcePolicy.web.domains,
    added,
    problems: waiting?.problems ?? [],
    pages: [...pages].map(([url, topics]) => ({ url, topics: [...topics] })),
  };
}

const named = ({ node }: LessonTopic) => `"${node.title}" (${node.id})`;

/** One line per chapter with topics that have no source. */
export function sourcelessLines(rig: Rig): string[] {
  const chapters = new Map<string, string[]>();
  for (const topic of topicsWithoutSource(rig)) {
    chapters.set(topic.track.title, [...(chapters.get(topic.track.title) ?? []), named(topic)]);
  }
  return [...chapters].map(([title, topics]) => `  ${title}: ${topics.join(", ")}`);
}

/** Why a proposed plan isn't ready to be approved, with the ways out; empty when it is. */
export function readinessProblems(rig: Rig): string[] {
  const plan = sitesForProposed(rig);
  if (plan === undefined) return [];
  const { id } = rig.manifest;
  const lines = sourcelessLines(rig);
  return [
    ...(lines.length === 0
      ? []
      : [
          [
            "these topics have no source yet, so the course can't be approved:",
            ...lines,
            `Add a page: rig plan edit ${id} --add-page <topic>=<address>`,
            `Or remove a topic: rig plan edit ${id} --remove-topic <topic>`,
            `Or ask for sources: rig revise ${id} "<what to change>"`,
          ].join("\n"),
        ]),
    ...plan.problems.map(
      (site) =>
        `${site} can't be allowed, because it isn't a site name. Remove its pages with rig plan edit ${id} --remove-page <topic>=<address>`,
    ),
  ];
}

/**
 * Why a researched update isn't ready to be approved; empty when it is. An update made without a
 * search has no list of sources, and needs none.
 */
export function updateProblems(rig: Rig | undefined): string[] {
  const missing = (rig === undefined ? null : courseUpdate(rig))?.attention.filter(
    ({ kind }) => kind === "no-source",
  );
  if (rig === undefined || missing === undefined || missing.length === 0) return [];
  const topics = missing.map(({ title, node }) => `"${title}" (${node})`).join(", ");
  return [
    `cannot approve yet; no source was found for: ${topics}. Add a page with rig plan edit, remove the topic, or run rig research ${rig.manifest.id} --pending`,
  ];
}
