import { hostnameSchema } from "@learn-rig/contract";
import { z } from "zod";

/**
 * The Designer's notes for the user (`notes.json` in staging, FEAT-005): web domains it
 * suggests adding to the source policy, with reasons, and open questions for the learner. They
 * are printed, never applied (D10), never committed and never written to the job log.
 */

/** Most entries of each list kept. */
const MAX_ENTRIES = 20;

export const designerNotesSchema = z.object({
  suggestedDomains: z
    .array(z.object({ domain: hostnameSchema, why: z.string().min(1).max(300) }))
    .max(MAX_ENTRIES)
    .default([]),
  questions: z.array(z.string().min(1).max(500)).max(MAX_ENTRIES).default([]),
});
export type DesignerNotes = z.infer<typeof designerNotesSchema>;

export interface ParsedNotes {
  /** Lines for `TaskOutput.notes`. */
  readonly lines: readonly string[];
  /** Why the file was ignored, when it was. */
  readonly warning?: string;
}

/** Lines for the user, from the notes. */
export function notesLines(notes: DesignerNotes): string[] {
  return [
    ...notes.suggestedDomains.map(({ domain, why }) => `suggested web domain: ${domain} (${why})`),
    ...notes.questions.map((question) => `question for you: ${question}`),
  ];
}

/**
 * Parses `notes.json`. A missing file is no notes; an invalid one is ignored with a warning,
 * never a gate error (the notes are advice, not content).
 */
export function parseDesignerNotes(text: string | undefined): ParsedNotes {
  if (text === undefined || text.trim() === "") {
    return { lines: [] };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (cause) {
    return { lines: [], warning: `notes.json is not valid JSON: ${(cause as Error).message}` };
  }
  const parsed = designerNotesSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      lines: [],
      warning: `notes.json does not match its format (${issue?.path.join(".") ?? ""}: ${issue?.message ?? "invalid"})`,
    };
  }
  return { lines: notesLines(parsed.data) };
}
