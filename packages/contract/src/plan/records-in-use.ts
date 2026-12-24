import { hostAllowed } from "../gates/source-policy.js";
import { levelId } from "../ids.js";
import type { NodeContent, Rig } from "../model.js";
import { siteOf } from "./sites.js";

/** A lesson that names a source record. */
export interface CitingLesson {
  readonly topic: string;
  readonly level: string;
}

/** Topic folder → source record id → the lessons that name it. */
export type RecordsInUse = ReadonlyMap<string, ReadonlyMap<string, readonly CitingLesson[]>>;

/** Every place in a folder that can name a source record, with the depth of its lesson. */
function named({ layers, overlays }: NodeContent): { level: string; ids: readonly string[] }[] {
  // A comparison has no depth of its own; the topic's first lesson leads to it.
  const first = levelId(Math.min(...layers.map(({ level }) => level), Number.MAX_SAFE_INTEGER));
  return [
    ...layers.map((layer) => ({
      level: levelId(layer.level),
      ids: [
        ...layer.beats.flatMap(({ cite }) => cite),
        ...layer.cheatsheets.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)),
        ...(layer.meta?.sources ?? []),
      ],
    })),
    ...overlays.map((overlay) => ({
      level: layers.length === 0 ? levelId(0) : first,
      ids: [
        ...overlay.mappings.flatMap(({ rows }) => rows.flatMap(({ cite }) => cite)),
        ...(overlay.meta?.sources ?? []),
      ],
    })),
  ];
}

/**
 * Which source records the course's lessons and comparisons name, in every topic folder. Topics
 * that were retired count too, because their files still have to pass the gates.
 */
export function recordsInUse(rig: Pick<Rig, "content">): RecordsInUse {
  const out = new Map<string, Map<string, CitingLesson[]>>();
  for (const [topic, content] of rig.content) {
    const records = new Map<string, CitingLesson[]>();
    for (const { level, ids } of named(content)) {
      for (const id of new Set(ids)) {
        const lessons = records.get(id) ?? [];
        if (!lessons.some((lesson) => lesson.level === level)) {
          lessons.push({ topic, level });
        }
        records.set(id, lessons);
      }
    }
    out.set(topic, records);
  }
  return out;
}

/** The lessons that cite a page on a site or below it, each once. The site can't be blocked then. */
export function lessonsCiting(
  { content }: Pick<Rig, "content">,
  site: string,
  inUse: RecordsInUse = recordsInUse({ content }),
): CitingLesson[] {
  const citing: CitingLesson[] = [];
  for (const [topic, { sources }] of content) {
    for (const { id, via } of sources) {
      if (via.type !== "web" || !hostAllowed(siteOf(via.url) ?? "", [site])) continue;
      for (const lesson of inUse.get(topic)?.get(id) ?? []) {
        if (!citing.some((c) => c.topic === topic && c.level === lesson.level)) {
          citing.push(lesson);
        }
      }
    }
  }
  return citing;
}
