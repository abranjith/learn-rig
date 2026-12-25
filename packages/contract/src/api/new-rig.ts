import { z } from "zod";
import { hostAllowed } from "../gates/source-policy.js";
import { contentIdSchema, hostnameSchema, humanIdSchema } from "../ids.js";
import { startPagesInputSchema } from "../ops/args.js";
import { jobFlagsSchema } from "./jobs.js";

/** Creating a course from the app (FEAT-029). Browser-safe. */

/** Windows can't create folders with these names. */
const RESERVED_FOLDER_NAMES = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

export function isReservedFolderName(id: string): boolean {
  return RESERVED_FOLDER_NAMES.test(id);
}

export const MAX_NEW_RIG_ANSWER_CHARS = 500;
export const MAX_NEW_RIG_COMPARE_CHARS = 200;
/** Own sources, sites to prefer and sites to avoid: at most this many of each. */
export const MAX_NEW_RIG_ENTRIES = 20;

const answer = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !text.includes("\0"), { message: "must not contain a NUL character" });
const sites = z.array(hostnameSchema).max(MAX_NEW_RIG_ENTRIES).default([]);

const answers = z.strictObject({
  topic: answer(MAX_NEW_RIG_ANSWER_CHARS),
  goal: answer(MAX_NEW_RIG_ANSWER_CHARS).optional(),
  prior: answer(MAX_NEW_RIG_ANSWER_CHARS).optional(),
  time: answer(MAX_NEW_RIG_ANSWER_CHARS).optional(),
  compare: answer(MAX_NEW_RIG_COMPARE_CHARS).optional(),
  /** Ids of sources that are already registered. */
  sources: z.array(contentIdSchema).max(MAX_NEW_RIG_ENTRIES).default([]),
  preferSites: sites,
  avoidSites: sites,
  startPages: startPagesInputSchema.default([]),
});

/** What the server writes and `rig new --answers` reads. */
export const newAnswersFileSchema = answers;

/** The form's answers. The browser never sends a folder, a path or a command. */
export const newRigRequestSchema = answers
  .extend({
    id: humanIdSchema.refine((id) => !isReservedFolderName(id), {
      message: "this name can't be used for a folder",
    }),
    gitConsent: z.boolean().default(false),
    flags: z
      .strictObject({
        model: jobFlagsSchema.shape.model,
        /** For the whole task. */
        maxTotalUsd: z.number().positive().max(1000).optional(),
      })
      .default({}),
  })
  .superRefine(({ preferSites, startPages, avoidSites }, ctx) => {
    const wanted = [...preferSites, ...startPages.map((page) => new URL(page).hostname)];
    for (const [index, site] of avoidSites.entries()) {
      if (wanted.some((host) => hostAllowed(host, [site])))
        ctx.addIssue({
          code: "custom",
          path: ["avoidSites", index],
          message: "this site is also one to use",
        });
    }
  });

/** One source as the app sees it: never its folder, command or address. */
export const newRigSourceSchema = z.object({ id: contentIdSchema, type: z.enum(["local", "mcp"]) });

/**
 * Adding a folder to the learner's own sources. Only a folder: a program or a server can be
 * added from the command line alone.
 */
export const addSourceFolderRequestSchema = z.strictObject({
  id: contentIdSchema,
  path: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((path) => !path.includes("\0"), { message: "must not contain a NUL character" }),
});

/** What the learner did in the system's folder window, which the server opens for the app. */
export const folderPickerResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("picked"), path: z.string().min(1) }),
  z.object({ status: z.literal("cancelled") }),
  /** The computer can't show the window, so the app asks for the path. */
  z.object({ status: z.literal("unavailable") }),
]);

export const newRigOptionsSchema = z.object({
  library: z.object({ path: z.string(), state: z.enum(["ready", "missing"]) }),
  needsGitConsent: z.boolean(),
  sources: z.array(newRigSourceSchema),
  /** Names that a new course can't have. */
  takenIds: z.array(z.string()),
});

export type NewRigRequest = z.infer<typeof newRigRequestSchema>;
export type NewRigRequestInput = z.input<typeof newRigRequestSchema>;
export type NewRigSource = z.infer<typeof newRigSourceSchema>;
export type FolderPickerResult = z.infer<typeof folderPickerResultSchema>;
export type AddSourceFolderRequest = z.infer<typeof addSourceFolderRequestSchema>;
export type NewRigOptions = z.infer<typeof newRigOptionsSchema>;
export type NewAnswersFile = z.infer<typeof newAnswersFileSchema>;
