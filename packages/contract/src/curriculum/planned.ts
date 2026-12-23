import type { Rig } from "../model.js";
import type { Curriculum, CurriculumNode, Track } from "../schemas/curriculum.js";
import type { PlannedSource, SourceVia } from "../schemas/sources.js";

/** How planned sources count (Rig Contract 1.3). Pure. */

/** Counted sources a lesson topic needs. */
export const MIN_TOPIC_SOURCES = 2;
/** A web page with less text than this is thin: kept, but not counted. */
export const THIN_PAGE_CHARS = 1500;

/** True for a web page with little text. A short note of the learner's own is never thin. */
export function isThin(source: Pick<PlannedSource, "via" | "chars">): boolean {
  return source.via.type === "web" && source.chars < THIN_PAGE_CHARS;
}

/** True when the source counts toward the ones its topic needs. */
export function isCounted(source: Pick<PlannedSource, "via" | "chars" | "bridge">): boolean {
  return source.bridge === undefined && !isThin(source);
}

/** A key that is equal for two locators of the same read. */
export function viaKey(via: SourceVia): string {
  switch (via.type) {
    case "web":
      return `web ${via.url.replace(/#.*$/s, "")}`;
    case "local":
      return `local ${via.source} ${via.path}`;
    case "mcp": {
      const args = Object.entries(via.args).sort(([a], [b]) => (a < b ? -1 : 1));
      return `mcp ${via.source} ${via.tool} ${JSON.stringify(args)}`;
    }
  }
}

export interface LessonTopic {
  readonly track: Track;
  readonly node: CurriculumNode;
}

/** Active topics that get lessons, in curriculum order: no challenges, nothing removed. */
export function lessonTopics(curriculum: Curriculum | undefined): LessonTopic[] {
  return (curriculum?.tracks ?? [])
    .filter((track) => !track.retired)
    .flatMap((track) =>
      track.nodes
        .filter((node) => !node.retired && node.role !== "boss")
        .map((node) => ({ track, node })),
    );
}

/**
 * True for a course that was researched: it has a planned source, or its research notes hold
 * anything besides blocked sites. An older course, or one made without research, is not.
 */
export function isResearched(rig: Pick<Rig, "curriculum" | "content" | "research">): boolean {
  const { leftOut = [], references = [], questions = [] } = rig.research ?? {};
  return (
    leftOut.length + references.length + questions.length > 0 ||
    lessonTopics(rig.curriculum).some(
      ({ node }) => (rig.content.get(node.id)?.planned.length ?? 0) > 0,
    )
  );
}

/** The lesson topics without any planned source, in curriculum order. */
export function topicsWithoutSource(rig: Pick<Rig, "curriculum" | "content">): LessonTopic[] {
  return lessonTopics(rig.curriculum).filter(
    ({ node }) => (rig.content.get(node.id)?.planned.length ?? 0) === 0,
  );
}

/** Ids of the lesson topics with fewer than two counted sources, in curriculum order. */
export function shortTopics(rig: Pick<Rig, "curriculum" | "content">): string[] {
  return lessonTopics(rig.curriculum)
    .filter(
      ({ node }) =>
        (rig.content.get(node.id)?.planned ?? []).filter(isCounted).length < MIN_TOPIC_SOURCES,
    )
    .map(({ node }) => node.id);
}
