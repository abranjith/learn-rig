import { rebuildRequestSchema } from "@learn-rig/contract";
import type { Clock } from "@learn-rig/store";
import type { Hono } from "hono";
import { jsonBody } from "../errors.js";
import type { RigCache } from "../rig-cache.js";

export function mountIndexRoute(
  app: Hono,
  cache: RigCache,
  clock: Clock,
  reconcile: () => Promise<{ imported: number }>,
): void {
  app.post("/api/index/rebuild", async (c) => {
    const { rig } = await jsonBody(c, rebuildRequestSchema);
    return cache.exclusive(async () => {
      if (rig) cache.resolve(rig);
      const start = clock();
      const jobs = await reconcile();
      await cache.refresh(rig);
      await reconcile();
      return c.json({
        rigs: rig ? 1 : cache.rows.length,
        jobsImported: jobs.imported,
        durationMs: Math.max(0, clock() - start),
      });
    });
  });
}
