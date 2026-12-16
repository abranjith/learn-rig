import { z } from "zod";
import { contentIdSchema, rigUuidSchema } from "../ids.js";

export const searchRequestSchema = z.strictObject({
  q: z.string().min(1).max(200),
  rig: rigUuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const searchResultSchema = z.array(
  z.object({
    rigUuid: rigUuidSchema,
    rigId: z.string(),
    docType: z.enum(["node", "layer", "bridge_entry", "cheat_sheet"]),
    nodeId: contentIdSchema,
    level: z.number().int().min(0).max(4).nullable(),
    bridgeId: contentIdSchema.nullable(),
    title: z.string(),
    snippet: z.object({
      text: z.string(),
      highlights: z.array(
        z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]),
      ),
    }),
  }),
);
export type SearchResult = z.infer<typeof searchResultSchema>;
