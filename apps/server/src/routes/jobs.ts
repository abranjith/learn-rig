import { jobListQuerySchema, jobParamsSchema, jobRequestSchema } from "@learn-rig/contract";
import type { Hono } from "hono";
import { z } from "zod";
import { jsonBody, validate } from "../errors.js";
import type { JobRunner } from "../jobs/runner.js";

const noArguments = z.strictObject({});

export function mountJobRoutes(app: Hono, jobs: JobRunner): void {
  app.post("/api/jobs", async (c) => c.json(jobs.start(await jsonBody(c, jobRequestSchema)), 202));
  app.get("/api/jobs", async (c) => {
    const { rig, limit, before } = validate(jobListQuerySchema, c.req.query());
    await jobs.reconcile();
    return c.json(
      jobs.list({
        limit,
        ...(rig === undefined ? {} : { rigUuid: rig }),
        ...(before === undefined ? {} : { before }),
      }),
    );
  });
  app.get("/api/jobs/:id", async (c) => {
    const { id } = validate(jobParamsSchema, c.req.param());
    await jobs.reconcile();
    const job = jobs.require(id);
    return c.json((await jobs.snapshot(id))?.job ?? job);
  });
  app.post("/api/jobs/:id/cancel", async (c) => {
    const { id } = validate(jobParamsSchema, c.req.param());
    await jsonBody(c, noArguments);
    return c.json(jobs.cancel(id));
  });
  app.post("/api/jobs/:id/ack", async (c) => {
    const { id } = validate(jobParamsSchema, c.req.param());
    await jsonBody(c, noArguments);
    return c.json(jobs.acknowledge(id));
  });
  app.post("/api/jobs/:id/revert", async (c) => {
    const { id } = validate(jobParamsSchema, c.req.param());
    await jsonBody(c, noArguments);
    return c.json(jobs.startRevert(id), 202);
  });
}
