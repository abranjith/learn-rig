import { coursePlan, type PlanResponse, rigParamsSchema } from "@learn-rig/contract";
import { findGitDir, gitInitSetting, type HomeContext, readConfig } from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, validate } from "../errors.js";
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
    const response: PlanResponse = {
      rig: { uuid: row.uuid, id: row.humanId, title: row.title },
      plan: coursePlan(loaded.rig),
      pendingChanges: loaded.rig.curriculum?.pendingChangeSet?.changes ?? [],
      needsGitConsent: await needsGitConsent(home, row.path),
      build,
    };
    return c.json(response);
  });
}
