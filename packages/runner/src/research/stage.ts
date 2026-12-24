import {
  isCounted,
  MIN_TOPIC_SOURCES,
  type PlannedSource,
  type Rig,
  type Track,
} from "@learn-rig/contract";
import { KEPT_PRIVATE, type OpenWebStaging } from "../designer/open-web.js";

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
  /** Sources the course has already, which this run does not store: for a waiting update. */
  readonly course: readonly PlannedSource[];
  /** Stored sources that stay whatever this run finds. */
  readonly base: readonly PlannedSource[];
  /** Web sources that make way once the run found something new. */
  readonly replaced: readonly PlannedSource[];
  /** The topic needs at least one new page, however many it has. */
  readonly wantsNew: boolean;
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

/** Everything the topic keeps and gained. */
export const sourcesSoFar = ({ course, base, found }: TopicWork) => [...course, ...base, ...found];

/** How many more counted sources the topic needs. */
export function stillNeeded(work: TopicWork): number {
  const missing = MIN_TOPIC_SOURCES - countOf(sourcesSoFar(work));
  return Math.max(missing, work.wantsNew && !hasNewSources(work) ? 1 : 0);
}

/** The course as an open run sees it, and what the run's names stand for. */
export interface CourseView {
  /** The parts of `course.json` that depend on the view. */
  readonly course: Readonly<Record<string, unknown>>;
  readonly depths: readonly string[];
  readonly comparisons: readonly object[];
  readonly chapter: { readonly title: string; readonly summary?: string };
  /** The name a topic or comparison has in this run. */
  readonly topicName: (id: string) => string;
  readonly topicText: (id: string) => {
    readonly title: string;
    readonly summary?: string;
    readonly after?: readonly string[];
  };
  readonly comparisonName: (id: string) => string;
}

/** The view of a course without sources of the learner's own: its own ids and texts. */
export function ownView(rig: Rig, track: Track): CourseView {
  const { manifest } = rig;
  const topics = (rig.curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes);
  const byId = new Map(topics.map((node) => [node.id, node]));
  return {
    course: {
      title: manifest.title,
      ...(manifest.description === undefined ? {} : { description: manifest.description }),
    },
    depths: manifest.levels.map(({ label }) => label),
    comparisons: manifest.bridges.map(({ id, label, familiar }) => ({ id, label, familiar })),
    chapter: {
      title: track.title,
      ...(track.summary === undefined ? {} : { summary: track.summary }),
    },
    topicName: (id) => id,
    topicText: (id) => {
      const node = byId.get(id);
      return {
        title: node?.title ?? id,
        ...(node?.summary === undefined ? {} : { summary: node.summary }),
        after: (node?.requires ?? []).map((other) => byId.get(other)?.title ?? other),
      };
    },
    comparisonName: (id) => id,
  };
}

/** The view of the one chapter in an open-web outline: handles, and only what may be shared. */
export function outlineView({ outline, table }: OpenWebStaging): CourseView {
  const [chapter] = outline.chapters;
  const topics = new Map(outline.chapters.flatMap(({ topics }) => topics.map((t) => [t.id, t])));
  const title = (handle: string) => topics.get(handle)?.title;
  return {
    course: { title: outline.title },
    depths: outline.depths.map(({ label }) => label),
    comparisons: outline.comparisons,
    chapter: {
      title: chapter?.title ?? KEPT_PRIVATE,
      ...(chapter?.summary === undefined ? {} : { summary: chapter.summary }),
    },
    topicName: (id) => table.add("topic", id),
    topicText: (id) => {
      const topic = topics.get(table.add("topic", id));
      const after = (topic?.requires ?? []).flatMap((handle) => title(handle) ?? []);
      return {
        title: topic?.title ?? KEPT_PRIVATE,
        ...(topic?.summary === undefined ? {} : { summary: topic.summary }),
        ...(after.length === 0 ? {} : { after }),
      };
    },
    comparisonName: (id) => table.add("comparison", id),
  };
}

/** `course.json`: who the course is for, and where the learner prefers to read. */
export function courseFile(rig: Rig, view: CourseView): string {
  const { manifest } = rig;
  const { goal, prior } = manifest.learner;
  const { domains } = manifest.sourcePolicy.web;
  const avoid = rig.research?.avoid ?? [];
  return json({
    ...view.course,
    ...(goal === undefined ? {} : { goal }),
    ...(prior === undefined ? {} : { priorKnowledge: prior }),
    depths: view.depths,
    comparisons: view.comparisons,
    preferredSites: domains,
    startPages: manifest.startPages ?? [],
    ...(avoid.length === 0 ? {} : { avoidSites: avoid }),
  });
}

/** The web pages of a list as the agent sees them; everything private is left out. */
function webPages(view: CourseView, sources: readonly Omit<PlannedSource, "id">[]) {
  return sources.flatMap(({ via, title, bridge }) =>
    via.type === "web"
      ? [
          {
            url: via.url,
            title,
            ...(bridge === undefined ? {} : { bridge: view.comparisonName(bridge) }),
          },
        ]
      : [],
  );
}

/** `topics.json`: the topics that still need pages, and what was tried for them. */
export function topicsFile(rig: Rig, view: CourseView, work: readonly TopicWork[]): string {
  const compares = rig.manifest.levels.some(({ analogies }) => analogies !== "none");
  return json({
    chapter: view.chapter,
    topics: work.map((topic) => {
      const has = sourcesSoFar(topic);
      const compared = new Set(has.map(({ bridge }) => bridge));
      return {
        id: view.topicName(topic.id),
        ...view.topicText(topic.id),
        pagesNeeded: stillNeeded(topic),
        comparisonsWithoutPage: compares
          ? rig.manifest.bridges
              .filter(({ id }) => !compared.has(id))
              .map(({ id }) => view.comparisonName(id))
          : [],
        alreadyHas: webPages(view, has),
        ...(topic.replaced.length === 0 ? {} : { earlierPages: webPages(view, topic.replaced) }),
        alreadyTried: topic.tried,
      };
    }),
  });
}
