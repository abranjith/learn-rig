import { z } from "zod";
import { contentIdSchema, levelIdSchema } from "../ids.js";

export const practiceRoleSchema = z.enum(["follow_up", "flashcard", "scenario"]);
export type PracticeRole = z.infer<typeof practiceRoleSchema>;

/**
 * A practice item envelope (plan §4). The payload is checked separately against the schema of
 * the item's kind, so one kind's rules never leak into another's.
 */
export const practiceItemSchema = z.strictObject({
  id: contentIdSchema,
  kind: contentIdSchema,
  role: practiceRoleSchema,
  level: levelIdSchema.optional(),
  bridge: contentIdSchema.optional(),
  tests: contentIdSchema.optional(),
  from: contentIdSchema.optional(),
  retired: z.boolean().default(false),
  formerly: z.array(contentIdSchema).default([]),
  payload: z.record(z.string(), z.unknown()),
});
export type PracticeItemEnvelope = z.infer<typeof practiceItemSchema>;

/** `nodes/<node>/practice.yaml`, before each item is checked on its own. */
export const practiceFileSchema = z.strictObject({ items: z.array(z.unknown()) });
