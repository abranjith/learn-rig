import { z } from "zod";
import { contentHashSchema, contentIdSchema, MAX_LEVELS } from "../ids.js";
import { rigParamsSchema } from "./rigs.js";

export const flagReasonSchema = z.enum([
  "incorrect",
  "outdated",
  "unclear",
  "source_mismatch",
  "other",
]);
const level = z
  .number()
  .int()
  .min(0)
  .max(MAX_LEVELS - 1);
const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const flagTargetSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("beat"), level, blockId: contentIdSchema }),
  z.strictObject({
    type: z.literal("bridge_row"),
    bridgeId: contentIdSchema,
    blockId: contentIdSchema,
  }),
  z.strictObject({ type: z.literal("question"), level, itemId: contentIdSchema }),
  z.strictObject({
    type: z.literal("bridge_question"),
    bridgeId: contentIdSchema,
    itemId: contentIdSchema,
  }),
]);
const flagData = z.strictObject({
  reason: flagReasonSchema,
  note: z.string().trim().max(2000).optional(),
});
function requireNote(value: z.infer<typeof flagData>, ctx: z.RefinementCtx) {
  if (value.reason === "other" && !value.note) {
    ctx.addIssue({
      code: "custom",
      path: ["note"],
      message: "Describe the issue when choosing Other",
    });
  }
}
export const flagDataSchema = flagData.superRefine(requireNote);
export const flagRequestSchema = flagData
  .extend({
    nodeId: contentIdSchema,
    target: flagTargetSchema,
    contentHash: contentHashSchema,
  })
  .superRefine(requireNote);

export const flagSchema = z.object({
  id,
  nodeId: contentIdSchema,
  target: flagTargetSchema,
  reason: flagReasonSchema,
  note: z.string().max(2000).nullable(),
  createdAt: z.number().int(),
  position: z.number().int().positive().optional(),
  /** For question targets: the question's prompt, cut to 200 characters. */
  subject: z.string().max(200).optional(),
});
export const flagGroupSchema = z.object({
  nodeId: contentIdSchema,
  nodeTitle: z.string(),
  level: level.nullable(),
  bridgeId: contentIdSchema.nullable(),
  contentHash: contentHashSchema,
  flags: z.array(flagSchema),
});
export const flagListSchema = z.array(flagGroupSchema);
export const flagParamsSchema = rigParamsSchema.extend({ id: z.coerce.number().pipe(id) });
export const flagDismissalSchema = z.object({ id, dismissed: z.literal(true) });

export type Flag = z.infer<typeof flagSchema>;
export type FlagReason = z.infer<typeof flagReasonSchema>;
export type FlagRequest = z.infer<typeof flagRequestSchema>;
export type FlagTarget = z.infer<typeof flagTargetSchema>;
export type FlagGroup = z.infer<typeof flagGroupSchema>;
