import { jobParamsSchema, pauseAfterPartRequestSchema } from "@learn-rig/contract";
import type { Hono } from "hono";
import { z } from "zod";
import { jsonBody, validate } from "../errors.js";
import type { JobRunner } from "../jobs/runner.js";

const noArguments = z.strictObject({});

/** The state and controls of builds (FEAT-027). A build is started like any other job. */
export function mountBuildRoutes(app: Hono, jobs: JobRunner): void {
  app.get("/api/builds/active", async (c) => c.json(await jobs.activeBuilds()));
  app.post("/api/builds/:id/pause-after-part", async (c) => {
    const { id } = validate(jobParamsSchema, c.req.param());
    const { enabled } = await jsonBody(c, pauseAfterPartRequestSchema);
    await jobs.reconcile();
    return c.json(await jobs.setPauseAfterPart(id, enabled));
  });
  app.post("/api/builds/:id/dismiss", async (c) => {
    const { id } = validate(jobParamsSchema, c.req.param());
    await jsonBody(c, noArguments);
    await jobs.reconcile();
    return c.json(jobs.dismissBuild(id));
  });
}
