import { z } from "zod";
import { lessonRequests } from "../build/requests.js";
import { hostAllowed } from "../gates/source-policy.js";
import { canonicalJson } from "../hash.js";
import { contentIdSchema, levelIdSchema, levelIndex } from "../ids.js";
import type { RequestEntry, Rig } from "../model.js";
import { blockedSites, siteOf } from "../plan/sites.js";

/** The sites and pages lessons asked for, worked out from the course's files (FEAT-030). */

export const siteRequestViewSchema = z.strictObject({
  target: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("site"), host: z.string() }),
    z.strictObject({ type: z.literal("page"), url: z.string(), node: contentIdSchema }),
  ]),
  /**
   * `open`: the course may not read it yet. `ready`: it may now, and these lessons were written
   * without it.
   */
  state: z.enum(["open", "ready"]),
  lessons: z.array(
    z.strictObject({
      node: contentIdSchema,
      title: z.string(),
      level: levelIdSchema,
      reason: z.string(),
      written: z.boolean(),
    }),
  ),
});
export type SiteRequestView = z.infer<typeof siteRequestViewSchema>;

/** A request of a lesson that could not be written; only a job log holds it. */
export interface LoggedRequest {
  readonly node: string;
  readonly depth: string;
  readonly reason: string;
  readonly site?: string | undefined;
  readonly page?: string | undefined;
}

/**
 * One entry per requested site or page, the open ones first. Requests for sites the course avoids
 * are left out, and so are lessons that aren't written and may read the site now, because the
 * next build tries those again. Pure.
 */
export function siteRequests(rig: Rig, logged: readonly LoggedRequest[] = []): SiteRequestView[] {
  const avoided = blockedSites(rig);
  const topics = new Map(
    (rig.curriculum?.tracks ?? [])
      .filter(({ retired }) => !retired)
      .flatMap(({ nodes }) => nodes.filter(({ retired }) => !retired))
      .map((node, index) => [node.id, { title: node.title, index }]),
  );
  // Judged by the same rules as the requests in the files.
  const failed = lessonRequests({
    ...rig,
    content: new Map(
      [...topics.keys()].map((id) => [
        id,
        {
          ...(rig.content.get(id) ?? { ...EMPTY, folder: id }),
          requests: logged
            .filter(({ node }) => node === id)
            .flatMap(({ depth, reason, site, page }): RequestEntry[] => {
              const entry = { depth, reason, file: "", index: 0 };
              if (site !== undefined) return [{ ...entry, site }];
              return page === undefined ? [] : [{ ...entry, page }];
            }),
        },
      ]),
    ),
  }).filter(({ answered }) => !answered);

  const views = new Map<string, SiteRequestView>();
  const seen = new Set<string>();
  for (const request of [...lessonRequests(rig), ...failed]) {
    const { node, depth, reason, answered } = request;
    const site = "site" in request ? request.site : undefined;
    const page = "page" in request ? request.page : undefined;
    const host = site ?? siteOf(page ?? "");
    if (host === undefined || hostAllowed(host, avoided)) continue;
    const written =
      rig.content.get(node)?.layers.some(({ level }) => level === levelIndex(depth)) === true;
    if (answered && !written) continue;
    const target: SiteRequestView["target"] =
      page === undefined ? { type: "site", host } : { type: "page", url: page, node };
    const key = canonicalJson(target);
    const lesson = `${key} ${node} ${depth}`;
    if (seen.has(lesson)) continue;
    seen.add(lesson);
    const view = views.get(key) ?? {
      target,
      state: answered ? ("ready" as const) : ("open" as const),
      lessons: [],
    };
    view.lessons.push({
      node,
      title: topics.get(node)?.title ?? node,
      level: depth,
      reason,
      written,
    });
    views.set(key, view);
  }
  const place = ({ node }: { readonly node: string }) => topics.get(node)?.index ?? 0;
  const name = ({ target }: SiteRequestView) => (target.type === "site" ? target.host : target.url);
  return [...views.values()]
    .map((view) => ({
      ...view,
      lessons: view.lessons.sort(
        (a, b) => place(a) - place(b) || (a.level < b.level ? -1 : a.level > b.level ? 1 : 0),
      ),
    }))
    .sort(
      (a, b) =>
        Number(a.state === "ready") - Number(b.state === "ready") ||
        (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0),
    );
}

const EMPTY = {
  layers: [],
  overlays: [],
  practice: [],
  sources: [],
  planned: [],
  requests: [],
} as const;
