import { z } from "zod";
import { contentIdSchema, hostnameSchema } from "../ids.js";
import { phaseSchema } from "./manifest.js";
import { leftOutSchema, MAX_LEFT_OUT } from "./research.js";
import { MAX_PLANNED_SOURCES, plannedSourceSchema } from "./sources.js";

// Defined here rather than imported, to avoid an import cycle with curriculum.ts.
const changeSetNodeSchema = z.strictObject({
  id: contentIdSchema,
  title: z.string().min(1).max(200),
  summary: z.string().min(1).max(300).optional(),
  role: z.enum(["concept", "overview", "boss"]).default("concept"),
  tags: z.array(z.string().min(1).max(64)).default([]),
  aliases: z.array(z.string().min(1).max(200)).default([]),
  requires: z.array(contentIdSchema).default([]),
});

export type ChangeSetNode = z.infer<typeof changeSetNodeSchema>;

/** A new chapter with all its topics, so a half-made chapter is impossible. */
const changeSetTrackSchema = z.strictObject({
  id: contentIdSchema,
  title: z.string().min(1).max(200),
  summary: z.string().min(1).max(300).optional(),
  nodes: z.array(changeSetNodeSchema).min(1),
});

/** One change to an approved curriculum, proposed by `rig revise` (FEAT-005). */
export const changeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("add"),
    track: contentIdSchema,
    node: changeSetNodeSchema,
    after: contentIdSchema.optional(),
  }),
  z.strictObject({ type: z.literal("retire"), id: contentIdSchema }),
  z.strictObject({
    type: z.literal("rename"),
    id: contentIdSchema,
    newId: contentIdSchema,
    title: z.string().min(1).max(200).optional(),
  }),
  z.strictObject({
    type: z.literal("move"),
    id: contentIdSchema,
    toTrack: contentIdSchema,
    after: contentIdSchema.optional(),
  }),
  z.strictObject({
    type: z.literal("reorder"),
    track: contentIdSchema,
    order: z.array(contentIdSchema).min(1),
  }),
  z.strictObject({
    type: z.literal("requires"),
    id: contentIdSchema,
    requires: z.array(contentIdSchema),
  }),
  // Rig Contract 1.4.
  z.strictObject({
    type: z.literal("add-track"),
    track: changeSetTrackSchema,
    /** The chapter it follows; last when absent. */
    afterTrack: contentIdSchema.optional(),
  }),
  /** Always added after the last part. */
  z.strictObject({ type: z.literal("add-phase"), phase: phaseSchema }),
]);
export type Change = z.infer<typeof changeSchema>;

/** The planned sources an update adds to one topic. */
export const updateSourcesSchema = z.strictObject({
  /** The topic's id after the whole set is applied. */
  node: contentIdSchema,
  planned: z.array(plannedSourceSchema).min(1).max(MAX_PLANNED_SOURCES),
});
export type UpdateSources = z.infer<typeof updateSourcesSchema>;

/**
 * A pending change set: takes effect only after `rig approve`. `sources`, `sites` and `leftOut`
 * are Rig Contract 1.4.
 */
export const changeSetSchema = z.strictObject({
  note: z.string().min(1).max(2000),
  changes: z.array(changeSchema).min(1),
  sources: z.array(updateSourcesSchema).optional(),
  /** Exactly the sites approval adds to `sourcePolicy.web.domains`. The runner writes them. */
  sites: z.array(hostnameSchema).optional(),
  leftOut: z.array(leftOutSchema).max(MAX_LEFT_OUT).optional(),
});
export type ChangeSet = z.infer<typeof changeSetSchema>;

/** Whether a curriculum's pending change set uses anything added in Rig Contract 1.4. */
export function usesUpdateFeatures(
  curriculum: { readonly pendingChangeSet?: ChangeSet | undefined } | undefined,
): boolean {
  const set = curriculum?.pendingChangeSet;
  return (
    set !== undefined &&
    (set.sources !== undefined ||
      set.sites !== undefined ||
      set.leftOut !== undefined ||
      set.changes.some(({ type }) => type === "add-track" || type === "add-phase"))
  );
}
