import {
  coursePlan,
  courseUpdate,
  hasPrivateSources,
  loggedRequests,
  type OpenWeb,
  openWebNames,
  openWebNamesRequestSchema,
  openWebRun,
  type PlanResponse,
  rigCoverage,
  rigParamsSchema,
  siteRequests,
  unwrittenLessons,
} from "@learn-rig/contract";
import { findGitDir, gitInitSetting, type HomeContext, readConfig } from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody, validate } from "../errors.js";
import type { JobRunner } from "../jobs/runner.js";
import type { RigCache } from "../rig-cache.js";

export interface PlanRouteOptions {
  home: HomeContext;
  cache: RigCache;
  jobs?: JobRunner | undefined;
}

/** Whether learn-rig must ask before it makes the course folder a Git repository. */
async function needsGitConsent(home: HomeContext, path: string): Promise<boolean> {
  if ((await findGitDir(path)) !== undefined) return false;
  return gitInitSetting(await readConfig(home.home.path, home.platform)) !== "always";
}

/** A course's plan, for the plan page (FEAT-028). Its contents are never logged. */
export function mountPlanRoutes(app: Hono, { home, cache, jobs }: PlanRouteOptions): void {
  app.get("/api/rigs/:rig/plan", async (c) => {
    const row = cache.resolve(validate(rigParamsSchema, c.req.param()).rig);
    const build = (await jobs?.latestBuild(row.uuid)) ?? null;
    // Read after the wait, so the plan isn't older than the build it is shown with.
    const loaded = cache.get(row.uuid);
    if (row.availability !== "available" || !row.path || !loaded)
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    const { rig } = loaded;
    const unwritten = unwrittenLessons(jobs?.buildProblems(row.uuid), rigCoverage(rig));
    const response: PlanResponse = {
      rig: { uuid: row.uuid, id: row.humanId, title: row.title },
      plan: coursePlan(rig),
      pendingChanges: rig.curriculum?.pendingChangeSet?.changes ?? [],
      update: courseUpdate(rig),
      openWeb: { private: hasPrivateSources(rig), names: openWebNames(rig, { for: "outline" }) },
      siteRequests: siteRequests(rig, loggedRequests(unwritten)),
      needsGitConsent: await needsGitConsent(home, row.path),
      build,
    };
    return c.json(response);
  });
  // A POST because the request can hold the learner's note, which must stay out of addresses.
  app.post("/api/rigs/:rig/open-web-names", async (c) => {
    const row = cache.resolve(validate(rigParamsSchema, c.req.param()).rig);
    const request = await jsonBody(c, openWebNamesRequestSchema);
    const loaded = cache.get(row.uuid);
    if (row.availability !== "available" || !loaded)
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    const run = openWebRun(loaded.rig, request);
    const names: OpenWeb =
      run === null
        ? { private: false, names: [] }
        : { private: hasPrivateSources(run.rig), names: openWebNames(run.rig, run.scope) };
    return c.json(names);
  });
}
