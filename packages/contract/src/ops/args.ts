import { z } from "zod";
import { hostAllowed } from "../gates/source-policy.js";
import {
  contentHashSchema,
  contentIdSchema,
  hostnameSchema,
  humanIdSchema,
  levelIdSchema,
  MAX_START_PAGES,
  semverRangeSchema,
  startPageSchema,
  ulidSchema,
} from "../ids.js";
import { assessKindSchema } from "../schemas/manifest.js";
import { MAX_AVOIDED_SITES } from "../schemas/research.js";

/**
 * Argument schemas of the runner's ops (FEAT-004 D2). They live in the contract so the server
 * (FEAT-008) can validate a job request without importing the runner. Later ops add theirs here.
 */

/** The part of a rig an op works on: everything, a track, a node, and optionally one level. */
export const scopeArgsSchema = z.strictObject({
  track: contentIdSchema.optional(),
  node: contentIdSchema.optional(),
  level: levelIdSchema.optional(),
});
export type ScopeArgs = z.infer<typeof scopeArgsSchema>;

/** `rig review <rig> [--track t] [--node n] [--level L] [--no-bridges]`. */
export const reviewArgsSchema = scopeArgsSchema
  .extend({ bridges: z.boolean().default(true) })
  .refine((args) => args.track === undefined || args.node === undefined, {
    message: "give --track or --node, not both",
  });
export type ReviewArgs = z.infer<typeof reviewArgsSchema>;

const taskLimit = z.number().int().min(1).max(500).optional();

export const authorArgsSchema = z
  .strictObject({
    level: levelIdSchema,
    tracks: z.array(contentIdSchema).min(1).max(50).optional(),
    node: contentIdSchema.optional(),
    bridgesOnly: z.boolean().default(false),
    regenerate: z.boolean().default(false),
    limit: taskLimit,
    phase: contentIdSchema.optional(),
  })
  .refine((args) => args.tracks === undefined || args.node === undefined, {
    message: "give --track or --node, not both",
  });
export type AuthorArgs = z.infer<typeof authorArgsSchema>;

const practiceCount = z.number().int().min(1).max(6);

export const quizArgsSchema = z.strictObject({
  node: contentIdSchema,
  level: levelIdSchema,
  count: practiceCount.default(2),
});
export type QuizArgs = z.infer<typeof quizArgsSchema>;

export const DEFAULT_SCENARIOS = 4;

export const assessArgsSchema = z
  .strictObject({
    what: assessKindSchema,
    tracks: z.array(contentIdSchema).min(1).max(50).optional(),
    node: contentIdSchema.optional(),
    level: levelIdSchema.optional(),
    count: practiceCount.optional(),
    limit: taskLimit,
    phase: contentIdSchema.optional(),
  })
  .refine((args) => args.tracks === undefined || args.node === undefined, {
    message: "give --track or --node, not both",
  })
  .refine((args) => args.what === "scenarios" || args.count === undefined, {
    message: "--count applies to scenarios",
  });
export type AssessArgs = z.infer<typeof assessArgsSchema>;

export const refreshArgsSchema = z
  .strictObject({
    track: contentIdSchema.optional(),
    node: contentIdSchema.optional(),
    checkOnly: z.boolean().default(false),
    includeUnreadable: z.boolean().default(false),
    limit: taskLimit,
  })
  .refine((args) => args.track === undefined || args.node === undefined, {
    message: "give --track or --node, not both",
  });
export type RefreshArgs = z.infer<typeof refreshArgsSchema>;

export const nextArgsSchema = z.strictObject({ limit: taskLimit });
export type NextArgs = z.infer<typeof nextArgsSchema>;

/** `rig revert <job-id> [--rig <rig>]`. */
export const revertArgsSchema = z.strictObject({
  job: ulidSchema,
  /** The rig folder; needed only when the job log is missing. */
  rig: z.string().min(1).optional(),
});
export type RevertArgs = z.infer<typeof revertArgsSchema>;

/** An absolute filesystem path, POSIX (`/x`) or Windows (`C:\\x`, `\\\\server\\share`). */
const absolutePathSchema = z
  .string()
  .min(1)
  .refine((value) => /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(value), {
    message: "must be an absolute path",
  });

/** The default content license of a new rig. */
export const DEFAULT_RIG_LICENSE = "CC-BY-4.0";

/**
 * The interview's source choices: ids that already exist in the user's source registry when
 * the job starts, plus web domains (FEAT-005 §2).
 */
export const interviewSourcesSchema = z.strictObject({
  local: z.array(contentIdSchema).default([]),
  mcp: z.array(contentIdSchema).default([]),
  web: z
    .strictObject({
      domains: z.array(hostnameSchema).default([]),
      search: z.boolean().default(false),
    })
    .default({ domains: [], search: false }),
});
export type InterviewSources = z.infer<typeof interviewSourcesSchema>;

/** A URL without its fragment (`#…`); other text unchanged. */
export function withoutFragment(value: string): string {
  const hash = value.indexOf("#");
  return hash === -1 ? value : value.slice(0, hash);
}

/**
 * `rig new <id> …`: the interview (FEAT-005). The CLI computes `dir`; the server never sends it.
 */
export const newArgsSchema = z
  .strictObject({
    /** The rig's human id and folder name. */
    id: humanIdSchema,
    topic: z.string().min(1).max(500),
    goal: z.string().min(1).max(500).optional(),
    prior: z.string().min(1).max(500).optional(),
    time: z.string().min(1).max(500).optional(),
    /** "Compare with something you already know": becomes one declared bridge. */
    compare: z
      .strictObject({
        familiar: z.string().min(1).max(200),
        id: contentIdSchema.optional(),
        label: z.string().min(1).max(64).optional(),
      })
      .optional(),
    license: z.string().min(1).max(64).default(DEFAULT_RIG_LICENSE),
    sources: interviewSourcesSchema.default({
      local: [],
      mcp: [],
      web: { domains: [], search: false },
    }),
    /**
     * Pages to start reading from (Rig Contract 1.1). The fragment is removed; each host must be
     * one of `sources.web.domains` (the CLI adds it there).
     */
    startPages: z
      .array(z.string().transform(withoutFragment).pipe(startPageSchema))
      .max(MAX_START_PAGES)
      .optional(),
    /**
     * Research the outline on the open web (FEAT-024). `sources.web.domains` then holds the
     * sites the learner prefers, and web search needs no permission of its own.
     */
    research: z.boolean().default(false),
    /** Sites the learner doesn't want pages from; only with `research`. */
    avoid: z.array(hostnameSchema).max(MAX_AVOIDED_SITES).default([]),
    /** The rig folder (`<library or --in>/<id>`), absolute. */
    dir: absolutePathSchema,
  })
  .superRefine((args, ctx) => {
    if (!args.research && args.avoid.length > 0) {
      ctx.addIssue({ code: "custom", path: ["avoid"], message: "sites to avoid need research" });
    }
    for (const domain of args.sources.web.domains) {
      if (hostAllowed(domain, args.avoid)) {
        ctx.addIssue({
          code: "custom",
          path: ["avoid"],
          message: `${domain} is both a site to use and a site to avoid`,
        });
      }
    }
    for (const [index, page] of (args.startPages ?? []).entries()) {
      const host = new URL(page).hostname;
      if (!hostAllowed(host, args.sources.web.domains)) {
        ctx.addIssue({
          code: "custom",
          path: ["startPages", index],
          message: `the starting page's host ${host} must be one of sources.web.domains`,
        });
      }
    }
  });
export type NewArgs = z.infer<typeof newArgsSchema>;
export type NewArgsInput = z.input<typeof newArgsSchema>;

/** `rig revise <rig> "<note>"`. */
export const reviseArgsSchema = z.strictObject({
  note: z.string().trim().min(1, { message: "the note must not be empty" }).max(2000),
});
export type ReviseArgs = z.infer<typeof reviseArgsSchema>;

/**
 * `rig grade <rig> --scenario <id> …` (one round), or `rig grade <rig> --calibrate`
 * (FEAT-012). File paths stay in the CLI; they are never op args.
 */
export const gradeArgsSchema = z.union([
  z.strictObject({
    scenario: contentIdSchema,
    round: z.union([z.literal(1), z.literal(2)]).default(1),
    expectHash: contentHashSchema.optional(),
  }),
  z.strictObject({
    calibrate: z.literal(true),
    scenario: contentIdSchema.optional(),
    case: contentIdSchema.optional(),
  }),
]);
export type GradeArgs = z.infer<typeof gradeArgsSchema>;
export type GradeRoundArgs = Extract<GradeArgs, { round: 1 | 2 }>;
export type CalibrateArgs = Extract<GradeArgs, { calibrate: true }>;

/**
 * `rig research <rig> [--track <id>…]` (FEAT-024). `open` searches the web; `notes` reads the
 * learner's own sources without any web access.
 */
export const researchArgsSchema = z.strictObject({
  mode: z.enum(["open", "notes"]).default("open"),
  /** Chapters to work on; absent for every chapter. */
  tracks: z.array(contentIdSchema).min(1).max(100).optional(),
  /** Research every topic of the chapters again, not only the ones that need sources. */
  redo: z.boolean().default(false),
});
export type ResearchArgs = z.infer<typeof researchArgsSchema>;

/** One exact change to a course's plan. Later features add their own to this union. */
export const planEditSchema = z.discriminatedUnion("type", [
  /** Raises the range of the Rig Contract the course declares; never lowers it. */
  z.strictObject({ type: z.literal("contract-range"), range: semverRangeSchema }),
]);
export type PlanEdit = z.infer<typeof planEditSchema>;

export const planEditArgsSchema = z.strictObject({ edits: z.array(planEditSchema).min(1).max(50) });
export type PlanEditArgs = z.infer<typeof planEditArgsSchema>;

/** `rig approve <rig>`: no arguments. */
export const approveArgsSchema = z.strictObject({});
export type ApproveArgs = z.infer<typeof approveArgsSchema>;

/** `rig bridge add <rig> <bridge> --label <text> [--familiar <text>]`. */
export const bridgeAddArgsSchema = z.strictObject({
  bridge: contentIdSchema,
  label: z.string().min(1).max(64),
  /** What the bridge maps from; defaults to the label. */
  familiar: z.string().min(1).max(200).optional(),
});
export type BridgeAddArgs = z.infer<typeof bridgeAddArgsSchema>;
