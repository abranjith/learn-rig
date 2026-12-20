import { HIGHLIGHT_TONES, type SearchRowProps } from "@learn-rig/ui";
import { depthLabel, lessonLabel } from "../../copy/index.js";
import { searchCopy } from "../../copy/search.js";
import type { LessonHit, Ranked, SnippetData } from "./rank.js";
import type { CourseEntry } from "./registry.js";

/** The type label of a lesson hit: Topic, "Lesson · {depth}", Comparison or Cheat sheet. */
export function lessonType(hit: LessonHit, levels: readonly { label: string }[] = []) {
  switch (hit.docType) {
    case "node":
      return searchCopy.topic;
    case "layer":
      return hit.level === null ? searchCopy.lesson : lessonLabel(depthLabel(levels, hit.level));
    case "bridge_entry":
      return searchCopy.bridge;
    case "cheat_sheet":
      return searchCopy.cheatSheet;
  }
}

/** Puts a label before a snippet, shifting its highlight ranges to match. */
function prefixed(label: string, snippet: SnippetData): SnippetData {
  if (!snippet.text) return { text: label, highlights: [] };
  const prefix = `${label} · `;
  return {
    text: prefix + snippet.text,
    highlights: snippet.highlights.map(([a, b]) => [a + prefix.length, b + prefix.length] as const),
  };
}

export interface RowContext {
  /** Course entries in title order: their index picks the course tile's tone. */
  readonly courses: readonly CourseEntry[];
  /** A course's depth labels, when its detail is cached. */
  readonly levels: (rigUuid: string) => readonly { label: string }[];
}

/** What a SearchRow shows for one ranked item. */
export function rowModel({ item, title, detail }: Ranked, context: RowContext): SearchRowProps {
  switch (item.type) {
    case "lessons": {
      const course = context.courses.find((entry) => entry.id === item.hit.rigUuid);
      return {
        tile: { text: "Le", tone: "yellow" },
        title,
        detail: prefixed(lessonType(item.hit, context.levels(item.hit.rigUuid)), detail),
        where: course?.title ?? item.hit.rigId,
      };
    }
    case "courses": {
      const index = Math.max(
        0,
        context.courses.findIndex((entry) => entry.id === item.entry.id),
      );
      return {
        tile: { text: "Co", tone: HIGHLIGHT_TONES[index % HIGHLIGHT_TONES.length] ?? "yellow" },
        title,
        detail,
        where: searchCopy.where.course,
      };
    }
    case "pages":
      return {
        tile: { text: "Go", tone: "mint" },
        title,
        detail,
        where: item.entry.confirm
          ? searchCopy.tools
          : item.entry.kind === "action"
            ? searchCopy.where.action
            : searchCopy.where.page,
      };
    case "words":
      return { tile: { text: "Aa", tone: "lilac" }, title, detail, where: searchCopy.where.word };
  }
}
