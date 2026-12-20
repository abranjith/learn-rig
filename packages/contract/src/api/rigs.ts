import { z } from "zod";
import { diagnosticSchema } from "../diagnostics.js";
import { contentIdSchema, humanIdSchema, levelIdSchema, rigUuidSchema } from "../ids.js";
import { curriculumNodeSchema, curriculumStatusSchema } from "../schemas/curriculum.js";
import { bridgeSchema, manifestSchema, phaseSchema } from "../schemas/manifest.js";

export const rigAvailabilitySchema = z.enum([
  "available",
  "invalid",
  "incompatible",
  "missing",
  "unregistered",
]);
export const discoveredViaSchema = z.enum(["registered", "root", "library"]);
const count = z.number().int().nonnegative();
const nullableString = z.string().nullable();
export const rigRefSchema = z.union([rigUuidSchema, humanIdSchema]);
export const rigParamsSchema = z.strictObject({ rig: rigRefSchema });
export const registerRigRequestSchema = z.strictObject({ path: z.string().min(1).max(4096) });
export const rigSummarySchema = z.object({
  uuid: rigUuidSchema,
  id: z.string(),
  title: z.string(),
  path: nullableString,
  availability: rigAvailabilitySchema,
  discoveredVia: discoveredViaSchema.nullable(),
  curriculumStatus: curriculumStatusSchema.nullable(),
  hasPendingChangeSet: z.boolean(),
  contractVersion: nullableString,
  accent: manifestSchema.shape.accent,
  counts: z.object({ tracks: count, nodes: count, layers: count }).optional(),
  indexedAt: count.nullable(),
});
export const rigListSchema = z.object({
  rigs: z.array(rigSummarySchema),
  unreadable: z.array(z.object({ path: z.string(), message: z.string() })),
});
export const rigRegistrationSchema = rigSummarySchema.extend({
  insideGitRepository: z.boolean().optional(),
});
const levelSchema = z.object({ id: levelIdSchema, label: z.string() });
const cell = z.enum(["none", "draft", "reviewed", "n/a"]);
const total = z.object({ expected: count, written: count, reviewed: count });
const coverage = z.object({
  levels: z.array(levelSchema),
  bridges: z.array(bridgeSchema.pick({ id: true, label: true })),
  citations: manifestSchema.shape.citations,
  curriculumStatus: curriculumStatusSchema.nullable(),
  tracks: z.array(
    z.object({
      id: contentIdSchema,
      title: z.string(),
      nodes: z.array(
        z.object({
          id: contentIdSchema,
          title: z.string(),
          role: curriculumNodeSchema.shape.role,
          levels: z.record(z.string(), cell),
          bridges: z.record(z.string(), cell),
          followUps: z.record(z.string(), count),
          bridgeQuestions: z.record(z.string(), z.record(z.string(), count)),
          uncitedBeats: count,
          cards: z.object({ rows: count, carded: count }).optional(),
          scenarios: count.optional(),
        }),
      ),
    }),
  ),
  totals: z.object({
    levels: z.record(z.string(), total),
    bridges: z.record(z.string(), total),
    drafts: count,
    cards: z.object({ rows: count, carded: count, rowsWithoutId: count }),
    scenarios: z.object({ bosses: count, withEnough: count }),
    uncitedBeats: count,
  }),
});
const manifest = manifestSchema
  .pick({
    title: true,
    mentor: true,
    boss: true,
    accent: true,
    citations: true,
    startPages: true,
  })
  .extend({
    goal: z.string().optional(),
    levels: z.array(levelSchema),
    bridges: z.array(bridgeSchema),
  });
const curriculum = z.object({
  status: curriculumStatusSchema,
  tracks: z.array(
    z.object({
      id: contentIdSchema,
      title: z.string(),
      retired: z.boolean(),
      nodes: z.array(
        curriculumNodeSchema.pick({
          id: true,
          title: true,
          summary: true,
          role: true,
          requires: true,
          retired: true,
        }),
      ),
    }),
  ),
  pendingChanges: z.array(z.string()),
});
const phaseState = phaseSchema.extend({
  state: z.enum(["done", "partial", "pending", "waiting", "unsupported"]),
  done: count,
  total: count,
  waiting: count,
  reason: z.string().optional(),
});
const problems = z.object({
  errors: count,
  warnings: count,
  sample: z.array(diagnosticSchema).max(20),
});

export const rigDetailSchema = z.discriminatedUnion("availability", [
  rigSummarySchema.extend({
    availability: z.literal("available"),
    manifest,
    curriculum,
    coverage,
    phases: z.array(phaseState),
    problems,
  }),
  rigSummarySchema.extend({
    availability: z.enum(["invalid", "incompatible", "missing", "unregistered"]),
    problems,
  }),
]);
export const rebuildRequestSchema = z.strictObject({ rig: rigUuidSchema.optional() });
export const rebuildResultSchema = z.object({
  rigs: count,
  jobsImported: count,
  durationMs: count,
});

export type RigSummary = z.infer<typeof rigSummarySchema>;
export type RigDetail = z.infer<typeof rigDetailSchema>;
