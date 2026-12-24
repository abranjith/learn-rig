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
import { planEditFlag } from "../plan/flags.js";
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
    /** Several topics, such as the ones that asked for a site that is allowed now. */
    nodes: z.array(contentIdSchema).min(1).max(50).optional(),
    bridgesOnly: z.boolean().default(false),
    regenerate: z.boolean().default(false),
    limit: taskLimit,
    phase: contentIdSchema.optional(),
  })
  .refine(
    ({ tracks, node, nodes }) =>
      [tracks, node, nodes].filter((scope) => scope !== undefined).length <= 1,
    { message: "give --track or --node, not both" },
  );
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
    /** The digest of the preview the user agreed to; another result writes nothing. */
    expect: contentHashSchema.optional(),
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

/** Starting pages as the learner gives them: the fragment is removed. */
export const startPagesInputSchema = z
  .array(z.string().transform(withoutFragment).pipe(startPageSchema))
  .max(MAX_START_PAGES);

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
    startPages: startPagesInputSchema.optional(),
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
      } else if (hostAllowed(host, args.avoid)) {
        ctx.addIssue({
          code: "custom",
          path: ["startPages", index],
          message: `the starting page is on ${host}, a site to avoid`,
        });
      }
    }
  });
export type NewArgs = z.infer<typeof newArgsSchema>;
export type NewArgsInput = z.input<typeof newArgsSchema>;

const noteSchema = z.string().trim().min(1, { message: "the note must not be empty" }).max(2000);

/** The names an open-web run may use, in a course with sources of the learner's own. */
const sharedNamesArgs = {
  /** The digest of the names the learner agreed to share for this run. */
  shareNames: contentHashSchema.optional(),
  /** Names left out of it: ids of the course, chapters and topics, and depths such as `l1`. */
  keepPrivate: z.array(contentIdSchema).min(1).max(500).optional(),
};

/** `rig revise <rig> "<note>" [--no-research]`. */
export const reviseArgsSchema = z.strictObject({
  note: noteSchema,
  /** Work without the open web, with the learner's own sources, and find no sources afterwards. */
  noResearch: z.boolean().optional(),
  ...sharedNamesArgs,
});
export type ReviseArgs = z.infer<typeof reviseArgsSchema>;

/**
 * What the server accepts for `rig revise`: a note, chapters of an approved course to go deeper
 * in, or both.
 */
export const reviseRequestSchema = reviseArgsSchema
  .extend({
    note: noteSchema.optional(),
    deepen: z
      .strictObject({
        tracks: z.array(contentIdSchema).min(1).max(50),
        /** Each chapter's next depth when absent. */
        to: levelIdSchema.optional(),
      })
      .optional(),
  })
  .refine(({ note, deepen }) => note !== undefined || deepen !== undefined, {
    message: "give a note, or chapters to go deeper in",
  });
export type ReviseRequest = z.infer<typeof reviseRequestSchema>;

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
  /** Exactly these topics, whatever sources they have; `rig revise` names them. */
  topics: z.array(contentIdSchema).min(1).max(500).optional(),
  /** What the learner asked for, as guidance for the search. */
  note: noteSchema.optional(),
  /** Find sources for the changes that wait for approval, and save them with those changes. */
  pending: z.boolean().default(false),
  ...sharedNamesArgs,
});
export type ResearchArgs = z.infer<typeof researchArgsSchema>;

/**
 * What the server accepts for `rig research`. Without `tracks`, only topics that need sources are
 * researched. With them, every web page planned in those chapters is replaced.
 */
export const researchRequestSchema = researchArgsSchema
  .pick({ tracks: true, shareNames: true, keepPrivate: true })
  .extend({ pending: z.boolean().optional() });
export type ResearchRequest = z.infer<typeof researchRequestSchema>;

/** A site or a page address as the learner gives it. The plan's rules check what it means. */
const plainText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: a command line can't hold them.
    .regex(/^[^\u0000-\u001f\u007f]*$/, { message: "must not hold control characters" });
const idList = z.array(contentIdSchema).min(1).max(500);

const planEditOptions = [
  z.strictObject({ type: z.literal("remove-topic"), topic: contentIdSchema }),
  z.strictObject({ type: z.literal("remove-chapter"), chapter: contentIdSchema }),
  /** Every active topic of the chapter, once. */
  z.strictObject({ type: z.literal("order-topics"), chapter: contentIdSchema, topics: idList }),
  /** Every active chapter, once. */
  z.strictObject({ type: z.literal("order-chapters"), chapters: idList }),
  /** Also drops every deeper one, because a deeper lesson needs the one before it. */
  z.strictObject({
    type: z.literal("drop-depth"),
    chapter: contentIdSchema,
    level: levelIdSchema,
  }),
  /** Every part, once. */
  z.strictObject({ type: z.literal("order-parts"), parts: idList }),
  z.strictObject({ type: z.literal("remove-part"), part: contentIdSchema }),
  z.strictObject({ type: z.literal("block-site"), site: plainText(2000) }),
  z.strictObject({ type: z.literal("allow-site"), site: plainText(2000) }),
  z.strictObject({ type: z.literal("add-page"), topic: contentIdSchema, url: plainText(2000) }),
  z.strictObject({ type: z.literal("remove-page"), topic: contentIdSchema, url: plainText(2048) }),
  /** Drops the changes that wait for approval (FEAT-030). */
  z.strictObject({ type: z.literal("discard-update") }),
  /** Takes a topic or chapter the waiting changes add out of them again. */
  z.strictObject({ type: z.literal("remove-new"), id: contentIdSchema }),
  /** Answers what lessons asked for: a site, or a page of one topic or of every one that asked. */
  z.strictObject({
    type: z.literal("answer-request"),
    target: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("site"), host: plainText(2000) }),
      z.strictObject({
        type: z.literal("page"),
        url: plainText(2048),
        node: contentIdSchema.optional(),
      }),
    ]),
    answer: z.enum(["allow", "refuse", "dismiss"]),
  }),
] as const;

/** One exact change to a course's plan (FEAT-025). */
export const planEditSchema = z.discriminatedUnion("type", planEditOptions);
export type PlanEdit = z.infer<typeof planEditSchema>;

/** learn-rig's own edit: raises the contract range the course declares; never lowers it. */
export const contractRangeEditSchema = z.strictObject({
  type: z.literal("contract-range"),
  range: semverRangeSchema,
});
export type ContractRangeEdit = z.infer<typeof contractRangeEditSchema>;

/**
 * The first step of `rig revise --deepen`: plans deeper lessons for chapters of an approved course,
 * together with the changes that already wait. `rig revise` then finds the sources.
 */
export const deepenEditSchema = z.strictObject({
  type: z.literal("deepen"),
  tracks: z.array(contentIdSchema).min(1).max(50),
  /** Each chapter's next depth when absent. */
  to: levelIdSchema.optional(),
  noResearch: z.boolean().optional(),
});
export type DeepenEdit = z.infer<typeof deepenEditSchema>;

export const MAX_PLAN_EDITS = 50;
/** The edits travel as command flags, and a Windows command line holds 32,767 characters. */
export const MAX_PLAN_EDIT_CHARS = 16_000;

/** What `rig plan edit` and the server accept. */
export const planEditRequestSchema = z
  .strictObject({ edits: z.array(planEditSchema).min(1).max(MAX_PLAN_EDITS) })
  // Counted as the command line will hold it: an encoded address can be much longer.
  .refine(
    ({ edits }) =>
      JSON.stringify({ edits }).length <= MAX_PLAN_EDIT_CHARS &&
      edits.reduce((sum, edit) => sum + planEditFlag(edit).join().length, 0) <= MAX_PLAN_EDIT_CHARS,
    {
      message: `the edits are longer than ${MAX_PLAN_EDIT_CHARS} characters; send fewer at a time`,
    },
  );
export type PlanEditRequest = z.infer<typeof planEditRequestSchema>;

/** The op's own arguments: the same edits, and the ones only learn-rig's own commands make. */
export const planEditArgsSchema = z.strictObject({
  edits: z
    .array(
      z.discriminatedUnion("type", [...planEditOptions, contractRangeEditSchema, deepenEditSchema]),
    )
    .min(1)
    .max(MAX_PLAN_EDITS),
});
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

export const buildArgsSchema = z.strictObject({
  approve: z.boolean().default(false),
  pauseAfterPart: z.boolean().default(false),
  maxTotalUsd: z.number().positive().optional(),
});
export type BuildArgs = z.infer<typeof buildArgsSchema>;
