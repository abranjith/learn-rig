import { z } from "zod";
import { contentIdSchema } from "../ids.js";
import { changeSetSchema } from "./change-set.js";

export const nodeRoleSchema = z.enum(["concept", "overview", "boss"]);
export type NodeRole = z.infer<typeof nodeRoleSchema>;

export const curriculumNodeSchema = z.strictObject({
  id: contentIdSchema,
  title: z.string().min(1).max(200),
  summary: z.string().min(1).max(300).optional(),
  role: nodeRoleSchema.default("concept"),
  tags: z.array(z.string().min(1).max(64)).default([]),
  aliases: z.array(z.string().min(1).max(200)).default([]),
  requires: z.array(contentIdSchema).default([]),
  formerly: z.array(contentIdSchema).default([]),
  retired: z.boolean().default(false),
});
export type CurriculumNode = z.infer<typeof curriculumNodeSchema>;

export const trackSchema = z.strictObject({
  id: contentIdSchema,
  title: z.string().min(1).max(200),
  summary: z.string().min(1).max(300).optional(),
  retired: z.boolean().default(false),
  nodes: z.array(curriculumNodeSchema).min(1),
});
export type Track = z.infer<typeof trackSchema>;

export const curriculumStatusSchema = z.enum(["proposed", "approved"]);

/** `curriculum.yaml`: tracks → nodes. Retired tracks and nodes stay in place as tombstones. */
export const curriculumSchema = z.strictObject({
  status: curriculumStatusSchema,
  tracks: z.array(trackSchema).min(1),
  pendingChangeSet: changeSetSchema.optional(),
});
export type Curriculum = z.infer<typeof curriculumSchema>;
