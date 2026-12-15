import { z } from "zod";
import {
  contentIdSchema,
  hostnameSchema,
  humanIdSchema,
  levelIdSchema,
  MAX_LEVELS,
  rigUuidSchema,
  semverRangeSchema,
  startPagesSchema,
} from "../ids.js";

/** Plan §7: when a level's guidance calls for analogies. */
export const analogyUseSchema = z.enum(["none", "when-helpful", "encouraged"]);

export const levelSchema = z.strictObject({
  label: z.string().min(1).max(64),
  guidance: z.string().min(1),
  analogies: analogyUseSchema.default("when-helpful"),
  wordBudget: z.number().int().positive(),
});
export type LevelDef = z.infer<typeof levelSchema>;

/** A declared bridge: prior knowledge the rig maps new concepts from. */
export const bridgeSchema = z.strictObject({
  id: contentIdSchema,
  label: z.string().min(1).max(64),
  familiar: z.string().min(1).max(200),
});
export type BridgeDef = z.infer<typeof bridgeSchema>;

/**
 * The rig's source policy. Ids and hostnames only (plan §6, "Untrusted rigs"): the commands
 * behind MCP sources and the folders behind local sources live in the user's source registry.
 */
export const sourcePolicySchema = z.strictObject({
  mcp: z.array(contentIdSchema).default([]),
  local: z.array(contentIdSchema).default([]),
  web: z
    .strictObject({
      domains: z.array(hostnameSchema).default([]),
      search: z.boolean().default(false),
    })
    .default({ domains: [], search: false }),
});
export type SourcePolicy = z.infer<typeof sourcePolicySchema>;

/** Keys that would let a rig choose a program, a path or a server. Rejected anywhere in the policy. */
export const FORBIDDEN_SOURCE_POLICY_KEYS: ReadonlySet<string> = new Set([
  "command",
  "cmd",
  "args",
  "arguments",
  "env",
  "environment",
  "url",
  "server",
  "path",
  "folder",
  "dir",
  "cwd",
]);

export const SOURCE_POLICY_MESSAGE =
  "a rig's source policy names sources by id only; commands and folders are added by the user with `rig sources add`";

export const assessKindSchema = z.enum(["cards", "scenarios"]);

export const contentOpSchema = z.enum(["author", "assess"]);

export const phaseSchema = z.strictObject({
  id: contentIdSchema,
  title: z.string().min(1).max(200),
  op: contentOpSchema,
  args: z
    .strictObject({
      level: levelIdSchema.optional(),
      tracks: z.array(contentIdSchema).optional(),
      what: assessKindSchema.optional(),
      bridgesOnly: z.boolean().optional(),
    })
    .default({}),
});
export type PhaseDef = z.infer<typeof phaseSchema>;

export const opSettingsSchema = z.strictObject({
  model: z.string().min(1).max(100).optional(),
  concurrency: z.number().int().min(1).max(8).optional(),
  maxBudgetUsd: z.number().positive().optional(),
});

export const citationModeSchema = z.enum(["required", "optional"]);

/** `rig.yaml`: the rig's manifest and profile. */
export const manifestSchema = z.strictObject({
  contract: semverRangeSchema,
  uuid: rigUuidSchema,
  id: humanIdSchema,
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  license: z.string().min(1).max(64),
  citations: citationModeSchema.default("required"),
  kinds: z.record(contentIdSchema, semverRangeSchema).default({}),
  learner: z.strictObject({
    persona: z.string().min(1),
    goal: z.string().min(1).optional(),
    prior: z.string().min(1).optional(),
    time: z.string().min(1).optional(),
  }),
  levels: z.array(levelSchema).min(1).max(MAX_LEVELS),
  bridges: z.array(bridgeSchema).default([]),
  mentor: z.strictObject({ name: z.string().min(1).max(100), voice: z.string().min(1) }),
  boss: z.strictObject({
    flavor: z.string().min(1),
    noun: z.string().min(1).max(40).optional(),
  }),
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, { message: "accent must be a color like `#3366cc`" })
    .optional(),
  sourcePolicy: sourcePolicySchema,
  /**
   * Pages to start reading from (Rig Contract 1.1). Outside `sourcePolicy` on purpose: each
   * page's host must already be an allowed domain, and a page grants no access of its own.
   */
  startPages: startPagesSchema.optional(),
  phases: z.array(phaseSchema).default([]),
  ops: z.record(contentIdSchema, opSettingsSchema).default({}),
});
export type Manifest = z.infer<typeof manifestSchema>;
