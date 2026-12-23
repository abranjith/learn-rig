import {
  type ApplyChangeSetResult,
  approvedSitesFor,
  type Curriculum,
  curriculumSchema,
  isResearched,
  type LessonTopic,
  lessonTopics,
  type NodeContent,
  type Rig,
  siteOf,
  topicsWithoutSource,
  waitingSites,
} from "@learn-rig/contract";
import { parse } from "yaml";
import type { PageToOpen } from "./open-pages.js";

/** What approving a course does to the sites it may read, and which pages must open first. */

/** The rig as `rig approve` would leave it: the change set applied, renamed folders moved. */
export function appliedRig(
  rig: Rig,
  curriculum: Curriculum,
  renames: readonly { from: string; to: string }[],
): Rig {
  const moved = new Map(renames.map((rename) => [rename.from, rename.to]));
  const content = new Map<string, NodeContent>();
  for (const [folder, node] of rig.content) {
    content.set(moved.get(folder) ?? folder, node);
  }
  return { ...rig, curriculum, content };
}

/** The course after its pending change set; undefined when the set doesn't give a valid outline. */
export function rigAfter(
  rig: Rig,
  result: Pick<ApplyChangeSetResult, "text" | "renames" | "diagnostics">,
): Rig | undefined {
  if (result.diagnostics.length > 0) return undefined;
  const parsed = curriculumSchema.safeParse(parse(result.text));
  return parsed.success ? appliedRig(rig, parsed.data, result.renames) : undefined;
}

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
