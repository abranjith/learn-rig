import { z } from "zod";
import {
  contentHashSchema,
  contentIdSchema,
  hostnameSchema,
  levelIdSchema,
  timestampSchema,
} from "../ids.js";
import { plannedUrlProblem } from "../web-address.js";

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

/** A date as a page states it, such as `2024-05-01`. */
export const pageDateSchema = z.iso.date();

/** Most planned sources, and most site requests, one topic holds. */
export const MAX_PLANNED_SOURCES = 12;
export const MAX_SITE_REQUESTS = 20;

/**
 * A source a topic's lessons should use (Rig Contract 1.3). Not a citation: a lesson cites only
 * what was read while it was written, so these ids are separate from `records`.
 */
export const plannedSourceSchema = z.strictObject({
  id: contentIdSchema,
  /** For a web page, the address after redirects. */
  via: sourceViaSchema,
  title: z.string().min(1).max(200),
  mediaType: z.string().min(1).max(100),
  why: z.string().min(1).max(300),
  /** When learn-rig opened it. */
  openedAt: timestampSchema,
  /** The page's own date, read from its metadata; absent when it states none. */
  published: pageDateSchema.optional(),
  /** Length of the normalized text. */
  chars: z.number().int().nonnegative(),
  /** The source covers the familiar side of this comparison. */
  bridge: contentIdSchema.optional(),
});
export type PlannedSource = z.infer<typeof plannedSourceSchema>;

const requestShape = { reason: z.string().min(1).max(300), depth: levelIdSchema };

/** A site, or one page, a lesson needed but was not allowed to read (Rig Contract 1.3). */
export const siteRequestSchema = z.union(
  [
    z.strictObject({ site: hostnameSchema, ...requestShape }),
    z.strictObject({
      page: z
        .url()
        .max(2048)
        .refine((value) => plannedUrlProblem(value) === undefined, {
          message: "a requested page must be an https page without credentials",
        }),
      ...requestShape,
    }),
  ],
  { error: "a request names either a `site` or a `page`, with a `reason` and a `depth`" },
);
export type SiteRequest = z.infer<typeof siteRequestSchema>;

/** `nodes/<node>/sources.yaml`, before each entry is checked on its own. */
export const sourcesFileSchema = z.strictObject({
  records: z.array(z.unknown()),
  planned: z.array(z.unknown()).optional(),
  requests: z.array(z.unknown()).optional(),
});
