import { z } from "zod";
import { contentHashSchema, contentIdSchema, timestampSchema } from "../ids.js";

/** How a source was read. Path and URL rules beyond shape are checked by the sources gate. */
export const sourceViaSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("web"),
    tool: z.string().min(1).max(100),
    url: z.url(),
  }),
  z.strictObject({
    type: z.literal("mcp"),
    source: contentIdSchema,
    tool: z.string().min(1).max(200),
    args: z.record(z.string(), z.unknown()).default({}),
  }),
  z.strictObject({
    type: z.literal("local"),
    source: contentIdSchema,
    path: z.string().min(1).max(1024),
  }),
]);
export type SourceVia = z.infer<typeof sourceViaSchema>;

/** A source record: where a claim came from. Never the raw content (plan §4). */
export const sourceRecordSchema = z.strictObject({
  id: contentIdSchema,
  via: sourceViaSchema,
  section: z.string().min(1).max(500).optional(),
  fetchedAt: timestampSchema,
  hash: contentHashSchema,
});
export type SourceRecord = z.infer<typeof sourceRecordSchema>;

/** `nodes/<node>/sources.yaml`, before each record is checked on its own. */
export const sourcesFileSchema = z.strictObject({ records: z.array(z.unknown()) });
