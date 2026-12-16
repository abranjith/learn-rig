import { searchRequestSchema } from "@learn-rig/contract";
import { activeBridges, type LearnerDatabase, searchIndex } from "@learn-rig/store";
import type { Hono } from "hono";
import { validate } from "../errors.js";

export function mountSearchRoute(app: Hono, db: LearnerDatabase): void {
  app.get("/api/search", (c) => {
    const input = c.req.query();
    if (input.q === "") {
      validate(searchRequestSchema, { ...input, q: " " });
      return c.json([]);
    }
    const { q, rig, limit } = validate(searchRequestSchema, input);
    return c.json(
      searchIndex(db, {
        q,
        limit,
        ...(rig === undefined ? {} : { rigUuid: rig }),
        activeBridges: activeBridges(db),
      }),
    );
  });
}
