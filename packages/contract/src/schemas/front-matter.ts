import { z } from "zod";
import { contentIdSchema, timestampSchema, ulidSchema } from "../ids.js";

export const reviewStatusSchema = z.enum(["draft", "reviewed"]);

/** Who produced a file: the runner (with full provenance, plan §4) or a person. */
export const generatedSchema = z.discriminatedUnion("by", [
  z.strictObject({
    by: z.literal("runner"),
    op: z.string().min(1).max(64),
    opVersion: z.string().min(1).max(32),
    agent: z.string().min(1).max(64),
    agentVersion: z.string().min(1).max(64),
    model: z.string().min(1).max(100),
    job: ulidSchema,
    at: timestampSchema,
  }),
  z.strictObject({
    by: z.literal("hand"),
    author: z.string().min(1).max(200).optional(),
    at: timestampSchema,
  }),
]);
export type Generated = z.infer<typeof generatedSchema>;

/** Front matter of a layer file (`nodes/<node>/L<n>.md`). */
export const layerFrontMatterSchema = z.strictObject({
  status: reviewStatusSchema,
  generated: generatedSchema,
  sources: z.array(contentIdSchema).default([]),
});
export type LayerFrontMatter = z.infer<typeof layerFrontMatterSchema>;

/** Front matter of a bridge overlay entry (`nodes/<node>/bridges/<bridge>.md`). */
export const overlayFrontMatterSchema = z.strictObject({
  status: reviewStatusSchema,
  generated: generatedSchema,
  sources: z.array(contentIdSchema).default([]),
  aliases: z.array(z.string().min(1).max(200)).default([]),
});
export type OverlayFrontMatter = z.infer<typeof overlayFrontMatterSchema>;
