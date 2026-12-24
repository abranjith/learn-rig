import { stat } from "node:fs/promises";
import { jobListQuerySchema, jobParamsSchema, jobRequestSchema } from "@learn-rig/contract";
import type { Hono } from "hono";
import { z } from "zod";
import { ApiError, jsonBody, validate } from "../errors.js";
import { GitChangesError, readJobChanges } from "../git/changes.js";
import type { JobRunner } from "../jobs/runner.js";
import type { ServerLogger } from "../logger.js";
import type { RigCache } from "../rig-cache.js";

const noArguments = z.strictObject({});

export function mountJobRoutes(
  app: Hono,
  jobs: JobRunner,
  logger: ServerLogger,
  cache?: RigCache,
): void {
  app.post("/api/jobs", async (c) =>
    c.json(await jobs.request(await jsonBody(c, jobRequestSchema)), 202),
  );
  app.get("/api/jobs", async (c) => {
    const { rig, op, parent, limit, before } = validate(jobListQuerySchema, c.req.query());
    await jobs.reconcileForPoll();
    return c.json(
      jobs.list({
        limit,
        ...(rig === undefined ? {} : { rigUuid: rig }),
        ...(op === undefined ? {} : { op }),
        ...(parent === undefined ? {} : { parent }),
        ...(before === undefined ? {} : { before }),
      }),
    );
  });
  app.get("/api/jobs/:id", async (c) => {
    const { id } = validate(jobParamsSchema, c.req.param());
    await jobs.reconcileForPoll();
    const job = jobs.require(id);
    return c.json((await jobs.snapshot(id))?.job ?? job);
  });
  app.get("/api/jobs/:id/changes", async (c) => {
    const start = performance.now();
    const { id } = validate(jobParamsSchema, c.req.param());
    await jobs.reconcile();
    const job = jobs.require(id);
    const rig = cache?.rows.find(({ uuid }) => uuid === job.rigUuid);
    if (
      rig?.availability !== "available" ||
      !rig.path ||
      !(await stat(rig.path).catch(() => undefined))?.isDirectory()
    ) {
      throw new ApiError(409, "rig_unavailable", "The rig folder is unavailable");
    }
    try {
      const changes = await readJobChanges({
        rigPath: rig.path,
        commits: job.commits.map((commit, index) => ({ ...commit, seq: index + 1 })),
      });
      logger.debug(
        { jobId: id, commits: changes.totals.commits, ms: Math.round(performance.now() - start) },
        "read job changes",
      );
      return c.json({ jobId: id, rig: { uuid: rig.uuid, id: rig.humanId }, ...changes });
    } catch (error) {
      if (error instanceof GitChangesError) {
        logger.warn(
          { jobId: id, command: error.command, stderr: error.stderr },
          "could not read job changes",
        );
      }
      throw error;
    }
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
