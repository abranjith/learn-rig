import type { Clock } from "@learn-rig/store";
import { Hono } from "hono";
import { routePath } from "hono/route";
import { ApiError } from "./errors.js";
import type { JobRunner } from "./jobs/runner.js";
import { createLogger, type ServerLogger } from "./logger.js";
import { mountContentRoutes } from "./routes/content.js";
import { mountFlagRoutes } from "./routes/flags.js";
import { mountIndexRoute } from "./routes/index-rebuild.js";
import { mountJobRoutes } from "./routes/jobs.js";
import { mountRigRoutes, type RigRouteOptions } from "./routes/rigs.js";
import { mountSearchRoute } from "./routes/search.js";
import { mountSettingsRoutes } from "./routes/settings.js";
import {
  authorize,
  type LocalPort,
  limitApiBody,
  localRequest,
  responseHeaders,
} from "./security.js";
import { mountStatic } from "./static.js";

export interface AppOptions {
  token: string;
  port: LocalPort;
  staticDir?: string;
  logger?: ServerLogger;
  mount?: (app: Hono) => void;
  services?: RigRouteOptions & { clock: Clock; reconcile: () => Promise<{ imported: number }> };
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
    mountContentRoutes(app, services.db, services.cache);
    mountFlagRoutes(app, services.db, services.cache, services.clock);
    mountSearchRoute(app, services.db);
    mountSettingsRoutes(app, services.db, services.clock);
    mountIndexRoute(app, services.cache, services.clock, services.reconcile);
  }
  if (jobs) mountJobRoutes(app, jobs);
  if (staticDir !== undefined) mountStatic(app, staticDir);
  return app;
}
