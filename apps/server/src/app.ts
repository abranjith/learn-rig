import type { Clock } from "@learn-rig/store";
import { Hono } from "hono";
import { routePath } from "hono/route";
import { monotonicFactory } from "ulid";
import type { ArenaGrading } from "./arena/grading.js";
import type { CourseCreation } from "./courses/create.js";
import { ApiError } from "./errors.js";
import type { JobRunner } from "./jobs/runner.js";
import { createLogger, type ServerLogger } from "./logger.js";
import { mountArenaRoutes } from "./routes/arena.js";
import { mountBuildRoutes } from "./routes/builds.js";
import { mountContentRoutes } from "./routes/content.js";
import { mountFlagRoutes } from "./routes/flags.js";
import { mountIndexRoute } from "./routes/index-rebuild.js";
import { mountJobRoutes } from "./routes/jobs.js";
import { mountNewRigRoutes } from "./routes/new-rig.js";
import { mountPlanRoutes } from "./routes/plan.js";
import { mountPracticeRoutes } from "./routes/practice.js";
import { mountProgressRoutes } from "./routes/progress.js";
import { mountReviewRunRoutes } from "./routes/review-runs.js";
import { mountRigRoutes, type RigRouteOptions } from "./routes/rigs.js";
import { mountSearchRoute } from "./routes/search.js";
import { mountSettingsRoutes } from "./routes/settings.js";
import { mountSourceRoutes } from "./routes/sources.js";
import {
  authorize,
  type LocalPort,
  limitApiBody,
  localRequest,
  responseHeaders,
} from "./security.js";
import type { FolderPicker } from "./sources/folder-picker.js";
import { mountStatic } from "./static.js";

export interface AppOptions {
  token: string;
  port: LocalPort;
  staticDir?: string;
  logger?: ServerLogger;
  mount?: (app: Hono) => void;
  services?: RigRouteOptions & {
    clock: Clock;
    reconcile: () => Promise<{ imported: number }>;
    /** Review-run ids (ULIDs); defaults to a monotonic factory on the clock. */
    newRunId?: () => string;
    /** Starts Arena grade jobs (FEAT-012). */
    arena?: ArenaGrading;
    /** Creates courses from the app's form (FEAT-029). */
    creation?: CourseCreation;
    /** Opens the system's folder window. Without it the app asks for a path. */
    pickFolder?: FolderPicker;
  };
  jobs?: JobRunner;
}

export function createApp({
  token,
  port,
  staticDir,
  logger = createLogger(),
  mount,
  services,
  jobs,
}: AppOptions): Hono {
  const app = new Hono();
  app.use("*", async (c, next) => {
    const start = performance.now();
    await next();
    logger.debug(
      {
        method: c.req.method,
        route: routePath(c) ?? "*",
        status: c.res.status,
        ms: Math.round(performance.now() - start),
      },
      "request",
    );
  });
  app.use("*", responseHeaders(port));
  app.use("*", localRequest(port));
  app.use("*", authorize(token));
  app.use("*", limitApiBody());
  app.onError((error, c) => {
    if (error instanceof ApiError) return error.response(c);
    const detail = (error.stack ?? error.name).replaceAll(token, "[Redacted]");
    logger.error({ err: detail }, "request failed");
    return new ApiError(500, "internal", "An internal error occurred").response(c);
  });
  app.notFound((c) => new ApiError(404, "not_found", "Route not found").response(c));
  mount?.(app);
  if (services) {
    mountRigRoutes(app, services);
    if (services.creation) mountNewRigRoutes(app, services.creation);
    mountPlanRoutes(app, { ...services, jobs });
    mountContentRoutes(app, services.db, services.cache);
    mountFlagRoutes(app, services.db, services.cache, services.clock);
    mountSearchRoute(app, services.db);
    mountSettingsRoutes(app, services.db, services.clock);
    mountSourceRoutes(app, services.home, services.clock, services.pickFolder);
    mountIndexRoute(app, services.cache, services.clock, services.reconcile);
    const { db, cache, clock } = services;
    const ids = monotonicFactory();
    mountPracticeRoutes(app, { db, cache, clock, logger, jobs, newId: () => ids(clock()) });
    mountProgressRoutes(app, { db, cache, clock });
    mountArenaRoutes(app, { db, cache, clock, grading: services.arena });

    mountReviewRunRoutes(app, {
      db,
      cache,
      clock,
      logger,
      newRunId: services.newRunId ?? (() => ids(clock())),
    });
  }
  if (jobs) {
    mountJobRoutes(app, jobs, logger, services?.cache);
    mountBuildRoutes(app, jobs);
  }
  if (staticDir !== undefined) mountStatic(app, staticDir);
  return app;
}
