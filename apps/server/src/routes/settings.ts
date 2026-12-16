import { settingsPatchSchema } from "@learn-rig/contract";
import { type Clock, type LearnerDatabase, patchSettings, readSettings } from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody } from "../errors.js";

export function mountSettingsRoutes(app: Hono, db: LearnerDatabase, clock: Clock): void {
  app.get("/api/settings", (c) => c.json(readSettings(db)));
  app.patch("/api/settings", async (c) => {
    const patch = await jsonBody(c, settingsPatchSchema);
    const result = patchSettings(db, patch, clock);
    if (!result.ok)
      throw new ApiError(422, "invalid_request", "Unknown rig or bridge", [
        { path: `rigs.${result.uuid}.activeBridge`, message: result.bridgeId ?? "Unknown rig" },
      ]);
    return c.json(result.settings);
  });
}
