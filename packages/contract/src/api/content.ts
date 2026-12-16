import { z } from "zod";
import { diagnosticSchema } from "../diagnostics.js";
import { contentHashSchema, contentIdSchema, levelIdSchema, timestampSchema } from "../ids.js";
import { curriculumNodeSchema } from "../schemas/curriculum.js";
import { layerFrontMatterSchema, reviewStatusSchema } from "../schemas/front-matter.js";
import { rigParamsSchema } from "./rigs.js";

const count = z.number().int().nonnegative();
const line = z.number().int().positive().optional();
const level = z.number().int().min(0).max(4);
const link = z.object({ url: z.string(), line });
export const nodeParamsSchema = rigParamsSchema.extend({ node: contentIdSchema });
export const layerParamsSchema = nodeParamsSchema.extend({ level: z.string().min(1).max(16) });
export const nodeDetailSchema = curriculumNodeSchema.extend({
  canonicalId: contentIdSchema,
  requestedId: contentIdSchema,
  track: z.object({ id: contentIdSchema, title: z.string() }),
  prerequisites: z.array(contentIdSchema),
  unlocks: z.array(contentIdSchema),
  layers: z.array(
    z.object({
      level,
      levelId: levelIdSchema,
      status: reviewStatusSchema,
      contentHash: contentHashSchema,
      wordCount: count,
    }),
  ),
  bridges: z.array(
    z.object({
      bridge: contentIdSchema,
      status: reviewStatusSchema,
      contentHash: contentHashSchema,
    }),
  ),
  practice: z.object({ follow_up: count, flashcard: count, scenario: count }),
});

const markdownNode = z.object({ type: z.string().min(1) }).catchall(z.json());
const knownBlock = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("prose"), node: markdownNode, line }),
  z.object({ kind: z.literal("diagram"), code: z.string(), line }),
  z.object({
    kind: z.literal("compare"),
    columns: z.array(z.string()),
    rows: z.array(z.array(z.string())),
    line,
  }),
  z.object({
    kind: z.literal("callout"),
    type: z.string().optional(),
    get blocks() {
      return z.array(block);
    },
    line,
  }),
  z.object({
    kind: z.literal("analogy"),
    familiar: z.string().optional(),
    concept: z.string().optional(),
    breaks: z.string().optional(),
    get blocks() {
      return z.array(block);
    },
    line,
  }),
]);
const knownKinds = new Set(["prose", "diagram", "compare", "callout", "analogy"]);
const unsupportedBlock = z
  .object({ kind: z.string().min(1), line })
  .refine(({ kind }) => !knownKinds.has(kind))
  .transform(({ line }) => ({ kind: "unsupported" as const, line }));
const block = z.union([knownBlock, unsupportedBlock]);
const row = z.object({ id: z.string().optional(), cite: z.array(z.string()), line });
export const layerBodySchema = z.object({
  hunches: z.array(z.object({ prompt: z.array(block), reveal: z.array(block).optional(), line })),
  beats: z.array(row.extend({ blocks: z.array(block) })),
  cheatsheets: z.array(
    z.object({
      rows: z.array(row.extend({ term: z.string().optional(), text: z.string() })),
      line,
    }),
  ),
  outline: z.array(z.object({ kind: z.enum(["hunch", "beat", "cheatsheet"]), line })),
  links: z.array(link),
  kindsUsed: z.record(z.string(), z.number().int().positive().nullable()),
  wordCount: count,
});
export const overlayBodySchema = z.object({
  mappings: z.array(
    z.object({
      rows: z.array(
        row.extend({ from: z.string().optional(), to: z.string().optional(), note: z.string() }),
      ),
      line,
    }),
  ),
  falseFriends: z.array(z.object({ text: z.string(), line })),
  breaks: z.array(z.object({ text: z.string(), line })),
  links: z.array(link),
});
const source = z.object({
  id: contentIdSchema,
  via: z.discriminatedUnion("type", [
    z.object({ type: z.literal("web"), tool: z.string() }),
    z.object({ type: z.literal("mcp"), source: contentIdSchema, tool: z.string() }),
    z.object({ type: z.literal("local"), source: contentIdSchema }),
  ]),
  url: z.url({ protocol: /^https$/ }).optional(),
  label: z.string().optional(),
  section: z.string().optional(),
  fetchedAt: timestampSchema,
});
export const layerResponseSchema = z.object({
  meta: layerFrontMatterSchema.pick({ status: true, generated: true }).nullable(),
  contentHash: contentHashSchema,
  body: layerBodySchema,
  sources: z.array(source),
  bridge: overlayBodySchema
    .extend({
      id: contentIdSchema.optional(),
      contentHash: contentHashSchema.optional(),
    })
    .nullable(),
  problems: z.array(diagnosticSchema),
});
export type LayerResponse = z.infer<typeof layerResponseSchema>;
export type NodeDetail = z.infer<typeof nodeDetailSchema>;
