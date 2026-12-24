import { newRigRequestSchema } from "@learn-rig/contract";
import type { Hono } from "hono";
import type { CourseCreation } from "../courses/create.js";
import { jsonBody } from "../errors.js";

/** Creating a course from the app. `new` stays out of `POST /api/jobs`. */
export function mountNewRigRoutes(app: Hono, creation: CourseCreation): void {
  app.get("/api/new-rig-options", async (c) => c.json(await creation.options()));
  app.post("/api/rigs/new", async (c) =>
    c.json(await creation.start(await jsonBody(c, newRigRequestSchema)), 202),
  );
}
