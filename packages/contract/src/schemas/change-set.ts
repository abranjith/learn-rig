import { z } from "zod";
import { contentIdSchema } from "../ids.js";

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
]);
export type Change = z.infer<typeof changeSchema>;

/** A pending change set: takes effect only after `rig approve`. */
export const changeSetSchema = z.strictObject({
  note: z.string().min(1).max(2000),
  changes: z.array(changeSchema).min(1),
});
export type ChangeSet = z.infer<typeof changeSetSchema>;
