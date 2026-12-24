import { z } from "zod";
import { buildParts } from "../build/parts.js";
import { lessonRequests } from "../build/requests.js";
import { buildPartSchema } from "../build/state.js";
import { courseWebAccess } from "../build/web-access.js";
import { rigCoverage } from "../coverage/coverage.js";
import { hostAllowed } from "../gates/source-policy.js";
import { levelId, levelIndex } from "../ids.js";
import type { Rig } from "../model.js";
import { startedParts } from "../plan/parts.js";
import { lessonsCiting, recordsInUse } from "../plan/records-in-use.js";
import {
  approvedSitesFor,
  blockedSites,
  plannedHosts,
  siteAllowed,
  siteOf,
} from "../plan/sites.js";
import { curriculumStatusSchema, nodeRoleSchema } from "../schemas/curriculum.js";
import { contentOpSchema } from "../schemas/manifest.js";
import { researchFileSchema } from "../schemas/research.js";
import { plannedSourceSchema, siteRequestSchema } from "../schemas/sources.js";
import {
  isCounted,
  isResearched,
  isThin,
  lessonTopics,
  MIN_TOPIC_SOURCES,
  topicsWithoutSource,
} from "./planned.js";

/**
 * A course's plan (FEAT-024): its outline with the sources of every topic, what needs the
 * learner's attention, the sites it reads and the build order. Computed from the files, never
 * stored.
 */
export const coursePlanSchema = z.strictObject({
  id: z.string(),
  uuid: z.string(),
  title: z.string(),
  status: curriculumStatusSchema,
  /** False for a course no one has looked for sources for. */
  researched: z.boolean(),
  /** The course's own names for its depths, shallowest first. */
  levels: z.array(z.strictObject({ id: z.string(), label: z.string() })),
  size: z.strictObject({
    chapters: z.number().int(),
    topics: z.number().int(),
    parts: z.number().int(),
    lessons: z.number().int(),
  }),
  attention: z.array(
    z.strictObject({
      topic: z.string(),
      title: z.string(),
      reason: z.enum(["no-source", "one-source"]),
      /** Web pages with little text, which don't count. */
      thin: z.number().int(),
    }),
  ),
  /** The outline rests on fewer than two references. */
  referencesShort: z.boolean(),
  chapters: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      /** Level ids the parts plan lessons for in this chapter, shallowest first. */
      depths: z.array(z.string()),
      topics: z.array(
        z.strictObject({
          id: z.string(),
          title: z.string(),
          summary: z.string().optional(),
          role: nodeRoleSchema,
          /** Level ids the parts plan lessons for. */
          depths: z.array(z.string()),
          /** It has a lesson already. */
          written: z.boolean(),
          sources: z.array(plannedSourceSchema),
          requests: z.array(siteRequestSchema),
        }),
      ),
    }),
  ),
  leftOut: researchFileSchema.shape.leftOut.unwrap(),
  references: researchFileSchema.shape.references.unwrap(),
  questions: z.array(z.string()),
  avoid: z.array(z.string()),
  sites: z.array(
    z.strictObject({
      name: z.string(),
      hosts: z.array(z.strictObject({ host: z.string(), approved: z.boolean() })),
      topics: z.number().int(),
    }),
  ),
  /** Every site the course reads or waits for, also ones no planned page is on. */
  siteAccess: z.array(
    z.strictObject({
      site: z.string(),
      /** `planned` before approval, and `waiting` when an approved course must allow it first. */
      state: z.enum(["planned", "approved", "waiting"]),
      topics: z.number().int(),
      /** Written lessons that cite a page there, so it can't be blocked. */
      citedBy: z.array(z.strictObject({ topic: z.string(), title: z.string(), level: z.string() })),
    }),
  ),
  /** `provided` when lessons get only the planned pages, because the course has private sources. */
  webAccess: z.enum(["live", "provided"]),
  /** What lessons asked to read and nobody has answered. */
  openRequests: z.array(
    z.strictObject({
      topic: z.string(),
      title: z.string(),
      depth: z.string(),
      reason: z.string(),
      site: z.string().optional(),
      page: z.string().optional(),
    }),
  ),
  /** Why `rig approve` would refuse a proposed plan. */
  approval: z.strictObject({
    withoutSource: z.array(z.string()),
    unusableSites: z.array(z.string()),
  }),
  parts: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      op: contentOpSchema,
      unit: buildPartSchema.shape.unit,
      state: buildPartSchema.shape.state,
      /** It has written something. */
      started: z.boolean(),
      lessons: z.number().int(),
      done: z.number().int(),
    }),
  ),
  pendingChangeSet: z.boolean(),
});
export type CoursePlan = z.infer<typeof coursePlanSchema>;
export type PlannedSite = CoursePlan["sites"][number];

const bare = (host: string) => host.replace(/^www\./, "");

/**
 * The sites of the planned web pages. Hosts belong together when one is the other or a subdomain
 * of it, without `www.`; a parent that isn't itself listed never joins two hosts, because it may
 * be a shared one.
 */
export function plannedSites(rig: Rig): PlannedSite[] {
  const topicsOf = plannedHosts(rig);
  const allowed = { domains: rig.manifest.sourcePolicy.web.domains, blocked: blockedSites(rig) };
  const names = [...new Set([...topicsOf.keys()].map(bare))];
  const groups = new Map<string, string[]>();
  for (const host of topicsOf.keys()) {
    // The shortest listed name that covers the host is a parent of every other one that does.
    const name = names
      .filter((candidate) => hostAllowed(bare(host), [candidate]))
      .reduce((a, b) => (b.length < a.length ? b : a));
    groups.set(name, [...(groups.get(name) ?? []), host]);
  }
  return [...groups]
    .map(([name, hosts]) => ({
      name,
      hosts: hosts.sort().map((host) => ({ host, approved: siteAllowed(host, allowed) })),
      topics: new Set(hosts.flatMap((host) => [...(topicsOf.get(host) ?? [])])).size,
    }))
    .sort((a, b) => b.topics - a.topics || (a.name < b.name ? -1 : 1));
}

/** The sites of planned pages, then the allowed sites that none of them covers. */
function siteAccess(rig: Rig, sites: readonly PlannedSite[]): CoursePlan["siteAccess"] {
  const titles = topicTitles(rig);
  const inUse = recordsInUse(rig);
  const citedBy = (site: string) =>
    lessonsCiting(rig, site, inUse).map(({ topic, level }) => ({
      topic,
      title: titles.get(topic) ?? topic,
      level,
    }));
  const names = sites.map(({ name }) => name);
  const open: "waiting" | "planned" = rig.curriculum?.status === "approved" ? "waiting" : "planned";
  return [
    ...sites.map(({ name, hosts, topics }) => ({
      site: name,
      state: hosts.every(({ approved }) => approved) ? ("approved" as const) : open,
      topics,
      citedBy: citedBy(name),
    })),
    ...rig.manifest.sourcePolicy.web.domains
      .filter((site) => !hostAllowed(site, names) && !hostAllowed(site, blockedSites(rig)))
      .map((site) => ({ site, state: "approved" as const, topics: 0, citedBy: citedBy(site) })),
  ];
}

const topicTitles = (rig: Rig) =>
  new Map((rig.curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map((n) => [n.id, n.title])));

/** Unanswered requests. Blocking a site answers its requests too. */
function openRequests(rig: Rig): CoursePlan["openRequests"] {
  const titles = topicTitles(rig);
  const blocked = blockedSites(rig);
  return lessonRequests(rig).flatMap(({ node, depth, reason, answered, ...target }) => {
    const { site, page } = target as { site?: string; page?: string };
    const host = site ?? siteOf(page ?? "") ?? "";
    if (answered || hostAllowed(host, blocked)) return [];
    return [{ topic: node, title: titles.get(node) ?? node, depth, reason, ...target }];
  });
}

/** Drops where an entry was found, which is of no use outside the loader. */
function entry<T extends { readonly file: string; readonly index: number }>(
  value: T,
): Omit<T, "file" | "index"> {
  const { file: _file, index: _index, ...rest } = value;
  return rest;
}

/** The plan of a loaded course. Pure. */
export function coursePlan(rig: Rig): CoursePlan {
  const { manifest, curriculum, research } = rig;
  const coverage = rigCoverage(rig);
  const parts = buildParts(rig, { availableOps: contentOpSchema.options });
  const started = startedParts(rig);
  const lessons = lessonTopics(curriculum);
  const plannedOf = (id: string) => rig.content.get(id)?.planned ?? [];
  const researched = isResearched(rig);

  const attention: CoursePlan["attention"] = [];
  if (researched) {
    for (const { node } of lessons) {
      const planned = plannedOf(node.id);
      const counted = planned.filter(isCounted).length;
      if (counted < MIN_TOPIC_SOURCES) {
        attention.push({
          topic: node.id,
          title: node.title,
          reason: counted === 0 ? "no-source" : "one-source",
          thin: planned.filter(isThin).length,
        });
      }
    }
    attention.sort((a, b) => Number(b.reason === "no-source") - Number(a.reason === "no-source"));
  }

  const author = manifest.phases.filter(
    (phase) => phase.op === "author" && phase.args.bridgesOnly !== true,
  );
  const depthsOf = (track: string, cells: Readonly<Record<string, string>>) =>
    [
      ...new Set(
        author
          .filter(({ args }) => args.tracks === undefined || args.tracks.includes(track))
          .flatMap(({ args }) => (args.level === undefined ? [] : [args.level])),
      ),
    ]
      .filter((level) => cells[level] !== undefined && cells[level] !== "n/a")
      .sort((a, b) => (levelIndex(a) ?? 0) - (levelIndex(b) ?? 0));

  const nodes = new Map(
    (curriculum?.tracks ?? []).flatMap((track) => track.nodes.map((node) => [node.id, node])),
  );
  const chapters = coverage.tracks.map((track) => {
    const topics = track.nodes.map((node) => {
      const summary = nodes.get(node.id)?.summary;
      return {
        id: node.id,
        title: node.title,
        ...(summary === undefined ? {} : { summary }),
        role: node.role,
        depths: depthsOf(track.id, node.levels),
        written: (rig.content.get(node.id)?.layers.length ?? 0) > 0,
        sources: plannedOf(node.id).map(entry),
        requests: (rig.content.get(node.id)?.requests ?? []).map(
          (request) => entry(request) as CoursePlan["chapters"][0]["topics"][0]["requests"][0],
        ),
      };
    });
    const depths = [...new Set(topics.flatMap((topic) => topic.depths))].sort();
    return { id: track.id, title: track.title, depths, topics };
  });
  const sites = plannedSites(rig);
  const asked = researched && curriculum?.status === "proposed";

  return {
    id: manifest.id,
    uuid: manifest.uuid,
    title: manifest.title,
    status: curriculum?.status ?? "proposed",
    researched,
    levels: manifest.levels.map(({ label }, index) => ({ id: levelId(index), label })),
    size: {
      chapters: chapters.length,
      topics: chapters.reduce((sum, { topics }) => sum + topics.length, 0),
      parts: parts.length,
      lessons: chapters.reduce(
        (sum, { topics }) => sum + topics.reduce((n, { depths }) => n + depths.length, 0),
        0,
      ),
    },
    attention,
    referencesShort:
      researched && research !== undefined && research.references.length < MIN_TOPIC_SOURCES,
    chapters,
    leftOut: [...(research?.leftOut ?? [])],
    references: [...(research?.references ?? [])],
    questions: [...(research?.questions ?? [])],
    avoid: [...(research?.avoid ?? [])],
    sites,
    siteAccess: siteAccess(rig, sites),
    webAccess: courseWebAccess(rig),
    openRequests: openRequests(rig),
    approval: {
      withoutSource: asked ? topicsWithoutSource(rig).map(({ node }) => node.id) : [],
      unusableSites: asked ? [...approvedSitesFor(rig).problems] : [],
    },
    parts: parts.map(({ id, title, op, unit, state, total, done }) => ({
      id,
      title,
      op,
      unit,
      state,
      started: started.has(id),
      lessons: total,
      done,
    })),
    pendingChangeSet: curriculum?.pendingChangeSet !== undefined,
  };
}
