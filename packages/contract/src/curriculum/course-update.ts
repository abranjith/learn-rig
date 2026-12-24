import { z } from "zod";
import { buildParts } from "../build/parts.js";
import { buildUnitSchema } from "../build/state.js";
import { courseWebAccess } from "../build/web-access.js";
import { diagnosticSchema } from "../diagnostics.js";
import { hostAllowed } from "../gates/source-policy.js";
import type { Rig } from "../model.js";
import { coversChapter } from "../plan/parts.js";
import { siteOf } from "../plan/sites.js";
import type { ChangeSet } from "../schemas/change-set.js";
import { type CurriculumNode, curriculumNodeSchema, type Track } from "../schemas/curriculum.js";
import { contentOpSchema } from "../schemas/manifest.js";
import { leftOutSchema } from "../schemas/research.js";
import { plannedSourceSchema } from "../schemas/sources.js";
import { previewUpdate } from "./apply-update.js";
import { addedLevels, formerIds, partCovers, updateResearchScope } from "./parts.js";
import { isCounted, MIN_TOPIC_SOURCES } from "./planned.js";

/**
 * What a pending change set would do to a course, for the plan page and the command line: the
 * course compared with itself after approval. Computed from the files, never stored.
 */

/** In order: when several fit a topic, the first one is its status. */
const topicStatusSchema = z.enum(["new", "removed", "renamed", "moved", "deeper", "changed"]);

export const updateTopicSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  summary: z.string().optional(),
  role: curriculumNodeSchema.shape.role,
  status: topicStatusSchema,
  /** The old title of a renamed topic, or the old chapter's title of a moved one. */
  from: z.string().optional(),
  /** Level ids of the lessons this update adds and that aren't written yet. */
  levels: z.array(z.string()),
  /** Titles of the topics it builds on. */
  requires: z.array(z.string()),
  planned: z.array(plannedSourceSchema),
});
export type UpdateTopic = z.infer<typeof updateTopicSchema>;

export const updateChapterSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  summary: z.string().optional(),
  status: z.enum(["new", "changed", "removed"]),
  /** Topics that stay are in another order. */
  reordered: z.boolean(),
  /** Level ids a new part adds. */
  deeper: z.array(z.string()),
  topics: z.array(updateTopicSchema),
});
export type UpdateChapter = z.infer<typeof updateChapterSchema>;

export const courseUpdateSchema = z.strictObject({
  note: z.string(),
  /** Only chapters with a change, in their new order. */
  chapters: z.array(updateChapterSchema),
  attention: z.array(
    z.strictObject({
      kind: z.enum(["no-source", "one-source"]),
      node: z.string(),
      title: z.string(),
    }),
  ),
  leftOut: z.array(leftOutSchema),
  sites: z.array(z.strictObject({ host: z.string(), topics: z.number().int() })),
  parts: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      op: contentOpSchema,
      /** What `total` counts. */
      unit: buildUnitSchema,
      level: z.string().optional(),
      /** Titles of the chapters it covers. */
      chapters: z.array(z.string()),
      total: z.number().int(),
    }),
  ),
  /** Only what the update adds. */
  size: z.strictObject({
    chapters: z.number().int(),
    topics: z.number().int(),
    lessons: z.number().int(),
    challenges: z.number().int(),
  }),
  /** The course has private sources and gets its first planned web page, so lessons lose the web. */
  openWebChange: z.boolean(),
  /** Why the changes no longer apply; empty when they do. */
  problems: z.array(diagnosticSchema),
});
export type CourseUpdate = z.infer<typeof courseUpdateSchema>;

interface Placed {
  readonly node: CurriculumNode;
  readonly track: Track;
}

/** Topics that aren't removed, by id, with their chapter. */
const placedTopics = (rig: Rig): Map<string, Placed> =>
  new Map(
    (rig.curriculum?.tracks ?? [])
      .filter(({ retired }) => !retired)
      .flatMap((track) =>
        track.nodes.filter(({ retired }) => !retired).map((node) => [node.id, { node, track }]),
      ),
  );

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Challenge topics that a part gives challenges. */
function coveredChallenges(rig: Rig): Set<string> {
  const parts = rig.manifest.phases.filter(
    ({ op, args }) => op === "assess" && args.what === "scenarios",
  );
  return new Set(
    [...placedTopics(rig)]
      .filter(
        ([, { node, track }]) =>
          node.role === "boss" && parts.some((part) => coversChapter(part, track.id)),
      )
      .map(([id]) => id),
  );
}

function sitesOf(set: ChangeSet): CourseUpdate["sites"] {
  return (set.sites ?? []).map((host) => ({
    host,
    topics: (set.sources ?? []).filter(({ planned }) =>
      planned.some(({ via }) => via.type === "web" && hostAllowed(siteOf(via.url) ?? "", [host])),
    ).length,
  }));
}

/** The pending update of a course; null when nothing waits. Pure. */
export function courseUpdate(rig: Rig): CourseUpdate | null {
  const set = rig.curriculum?.pendingChangeSet;
  if (rig.curriculum === undefined || set === undefined) return null;
  const preview = previewUpdate(rig);
  const { after, result } = preview;
  const base = { note: set.note, leftOut: [...(set.leftOut ?? [])], sites: sitesOf(set) };
  if (result.diagnostics.length > 0) {
    return {
      ...base,
      chapters: [],
      attention: [],
      parts: [],
      size: { chapters: 0, topics: 0, lessons: 0, challenges: 0 },
      openWebChange: false,
      problems: [...result.diagnostics],
    };
  }

  const before = placedTopics(rig);
  const now = placedTopics(after);
  const former = formerIds(result);
  const oldId = (id: string) => former.get(id) ?? id;
  const newId = new Map(result.renames.map(({ from, to }) => [from, to]));
  const added = addedLevels(rig, preview);
  const scope = updateResearchScope(rig, preview);
  const deeperTopics = new Set(
    scope.flatMap(({ nodes }) => nodes.filter((n) => n.reason === "deeper").map(({ id }) => id)),
  );
  const planned = new Map(set.sources?.map((entry) => [entry.node, entry.planned]));
  const titles = new Map(
    after.curriculum?.tracks.flatMap(({ nodes }) => nodes.map((n) => [n.id, n.title] as const)),
  );
  const oldParts = new Set(rig.manifest.phases.map(({ id }) => id));
  const newParts = after.manifest.phases.filter(({ id }) => !oldParts.has(id));

  const topicOf = (node: CurriculumNode, track: Track): UpdateTopic | undefined => {
    const old = before.get(oldId(node.id));
    const requires = (old?.node.requires ?? []).map((id) => newId.get(id) ?? id);
    let status: UpdateTopic["status"];
    let from: string | undefined;
    if (old === undefined) status = "new";
    else if (former.has(node.id)) {
      status = "renamed";
      from = old.node.title;
    } else if (old.track.id !== track.id) {
      status = "moved";
      from = old.track.title;
    } else if (deeperTopics.has(node.id)) status = "deeper";
    else if (!sameList([...requires].sort(), [...node.requires].sort())) status = "changed";
    else return undefined;
    return {
      id: node.id,
      title: node.title,
      ...(node.summary === undefined ? {} : { summary: node.summary }),
      role: node.role,
      status,
      ...(from === undefined ? {} : { from }),
      levels: added.get(node.id) ?? [],
      requires: node.requires.map((id) => titles.get(id) ?? id),
      planned: [...(planned.get(node.id) ?? [])],
    };
  };
  const removedTopic = ({ id, title, summary, role }: CurriculumNode): UpdateTopic => ({
    id,
    title,
    ...(summary === undefined ? {} : { summary }),
    role,
    status: "removed",
    levels: [],
    requires: [],
    planned: [],
  });

  const oldTracks = new Map(rig.curriculum.tracks.map((track) => [track.id, track]));
  const chapters = (after.curriculum?.tracks ?? []).flatMap((track): UpdateChapter[] => {
    const old = oldTracks.get(track.id);
    if (track.retired && old?.retired !== false) return [];
    const head = {
      id: track.id,
      title: track.title,
      ...(track.summary === undefined ? {} : { summary: track.summary }),
    };
    if (track.retired) {
      const topics = track.nodes.filter(({ id }) => before.has(oldId(id))).map(removedTopic);
      return [{ ...head, status: "removed", reordered: false, deeper: [], topics }];
    }
    const topics = track.nodes.flatMap((node) => {
      if (node.retired) return before.has(oldId(node.id)) ? [removedTopic(node)] : [];
      return topicOf(node, track) ?? [];
    });
    const deeper = [
      ...new Set(newParts.flatMap(({ args }) => (args.level === undefined ? [] : [args.level]))),
    ]
      .filter(
        (level) =>
          newParts.some((part) => partCovers(part, { track: track.id, level })) &&
          !rig.manifest.phases.some((part) => partCovers(part, { track: track.id, level })),
      )
      .sort();
    const stays = (list: readonly CurriculumNode[] | undefined, id: (id: string) => string) =>
      (list ?? [])
        .filter((node) => !node.retired)
        .map((node) => id(node.id))
        .filter((node) => now.get(node)?.track.id === track.id)
        .filter((node) => before.get(oldId(node))?.track.id === track.id);
    const reordered = !sameList(
      stays(old?.nodes, (id) => newId.get(id) ?? id),
      stays(track.nodes, (id) => id),
    );
    if (old !== undefined && topics.length === 0 && deeper.length === 0 && !reordered) return [];
    return [{ ...head, status: old === undefined ? "new" : "changed", reordered, deeper, topics }];
  });

  const attention: CourseUpdate["attention"] = [];
  for (const { id } of set.sources === undefined ? [] : scope.flatMap(({ nodes }) => nodes)) {
    const sources = after.content.get(id)?.planned ?? [];
    if (sources.filter(isCounted).length >= MIN_TOPIC_SOURCES) continue;
    const kind = sources.length === 0 ? "no-source" : "one-source";
    attention.push({ kind, node: id, title: titles.get(id) ?? id });
  }
  attention.sort((a, b) => Number(b.kind === "no-source") - Number(a.kind === "no-source"));

  const built = new Map(
    buildParts(after, { availableOps: contentOpSchema.options }).map((part) => [part.id, part]),
  );
  const active = (after.curriculum?.tracks ?? []).filter(({ retired }) => !retired);
  const challenges = coveredChallenges(rig);
  return {
    ...base,
    chapters,
    attention,
    parts: newParts.map((part) => ({
      id: part.id,
      title: part.title,
      op: part.op,
      unit: built.get(part.id)?.unit ?? "lesson",
      ...(part.args.level === undefined ? {} : { level: part.args.level }),
      chapters: active.filter(({ id }) => coversChapter(part, id)).map(({ title }) => title),
      total: built.get(part.id)?.total ?? 0,
    })),
    size: {
      chapters: chapters.filter(({ status }) => status === "new").length,
      topics: chapters.flatMap(({ topics }) => topics).filter(({ status }) => status === "new")
        .length,
      lessons: [...added.values()].reduce((sum, levels) => sum + levels.length, 0),
      challenges: [...coveredChallenges(after)].filter((id) => !challenges.has(oldId(id))).length,
    },
    openWebChange: courseWebAccess(rig) === "live" && courseWebAccess(after) === "provided",
    problems: [],
  };
}
