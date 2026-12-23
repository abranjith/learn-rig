import {
  isCounted,
  MIN_TOPIC_SOURCES,
  type PlannedSource,
  type Rig,
  type Track,
} from "@learn-rig/contract";

/**
 * What an open-web research run gets to read (FEAT-024). Nothing here may come from a private
 * source: no `rig.yaml`, no local or MCP id, and no title or reason of a planned source that
 * was not a web page. Pure.
 */

export const COURSE_FILE = "course.json";
export const TOPICS_FILE = "topics.json";
/** The learner's note, for a run that follows one. */
export const NOTE_FILE = "note.md";
/** Where the agent writes one file per topic, `<topic id>.json`. */
export const PLANNED_DIR = "planned";

/** A page that was refused in this job, with the reason. */
export interface TriedPage {
  readonly url: string;
  readonly reason: string;
}

/** What is known about one topic while its chapter is researched. */
export interface TopicWork {
  readonly id: string;
  /** Sources that stay whatever this run finds. */
  readonly base: readonly PlannedSource[];
  /** Web sources that make way once the run found something new. */
  readonly replaced: readonly PlannedSource[];
  /** What this run found so far. */
  readonly found: readonly Omit<PlannedSource, "id">[];
  readonly tried: readonly TriedPage[];
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const countOf = (sources: readonly Omit<PlannedSource, "id">[]) => sources.filter(isCounted).length;

/** True once the run found a source good enough to replace the earlier ones. */
export function hasNewSources(work: Pick<TopicWork, "found">): boolean {
  return countOf(work.found) > 0;
}

/** How many more counted sources the topic needs; a topic done again needs at least one. */
export function stillNeeded(work: TopicWork): number {
  const missing = MIN_TOPIC_SOURCES - countOf([...work.base, ...work.found]);
  return Math.max(missing, work.replaced.length > 0 && !hasNewSources(work) ? 1 : 0);
}

/** `course.json`: who the course is for, and where the learner prefers to read. */
export function courseFile(rig: Rig): string {
  const { manifest } = rig;
  const { goal, prior } = manifest.learner;
  const { domains } = manifest.sourcePolicy.web;
  const avoid = rig.research?.avoid ?? [];
  return json({
    title: manifest.title,
    ...(manifest.description === undefined ? {} : { description: manifest.description }),
    ...(goal === undefined ? {} : { goal }),
    ...(prior === undefined ? {} : { priorKnowledge: prior }),
    depths: manifest.levels.map(({ label }) => label),
    comparisons: manifest.bridges.map(({ id, label, familiar }) => ({ id, label, familiar })),
    preferredSites: domains,
    startPages: manifest.startPages ?? [],
    ...(avoid.length === 0 ? {} : { avoidSites: avoid }),
  });
}

/** The web pages of a list as the agent sees them; everything private is left out. */
function webPages(sources: readonly Omit<PlannedSource, "id">[]) {
  return sources.flatMap(({ via, title, bridge }) =>
    via.type === "web"
      ? [{ url: via.url, title, ...(bridge === undefined ? {} : { bridge }) }]
      : [],
  );
}

/** `topics.json`: the topics that still need pages, and what was tried for them. */
export function topicsFile(rig: Rig, track: Track, work: readonly TopicWork[]): string {
  const titles = new Map(
    (rig.curriculum?.tracks ?? []).flatMap(({ nodes }) =>
      nodes.map((node) => [node.id, node.title] as const),
    ),
  );
  const nodes = new Map(track.nodes.map((node) => [node.id, node]));
  const compares = rig.manifest.levels.some(({ analogies }) => analogies !== "none");
  return json({
    chapter: {
      title: track.title,
      ...(track.summary === undefined ? {} : { summary: track.summary }),
    },
    topics: work.map((topic) => {
      const node = nodes.get(topic.id);
      const has = [...topic.base, ...topic.found];
      const compared = new Set(has.map(({ bridge }) => bridge));
      return {
        id: topic.id,
        title: node?.title ?? topic.id,
        ...(node?.summary === undefined ? {} : { summary: node.summary }),
        after: (node?.requires ?? []).map((id) => titles.get(id) ?? id),
        pagesNeeded: stillNeeded(topic),
        comparisonsWithoutPage: compares
          ? rig.manifest.bridges.map(({ id }) => id).filter((id) => !compared.has(id))
          : [],
        alreadyHas: webPages(has),
        ...(topic.replaced.length === 0 ? {} : { earlierPages: webPages(topic.replaced) }),
        alreadyTried: topic.tried,
      };
    }),
  });
}
