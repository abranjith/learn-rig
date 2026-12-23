import { contentIdSchema, type SourceRecord, sourceViaSchema } from "@learn-rig/contract";
import { z } from "zod";

/**
 * What an agent writes for each source it used (FEAT-004 D4): the record without `fetchedAt` and
 * `hash`. The runner proves it against a read the agent really made, then hashes the source by
 * reading it itself.
 */
export const proposedSourceRecordSchema = z.strictObject({
  id: contentIdSchema,
  via: sourceViaSchema,
  section: z.string().min(1).max(500).optional(),
});
export type ProposedSourceRecord = z.infer<typeof proposedSourceRecordSchema>;

/** A read the agent made that succeeded and was not denied (input to the recorder). */
export type ObservedRead =
  | { readonly kind: "local"; readonly sourceId: string; readonly path: string }
  | { readonly kind: "web"; readonly url: string }
  | {
      readonly kind: "mcp";
      readonly sourceId: string;
      readonly tool: string;
      readonly args: unknown;
    };

export type { SourceRecord };

/** Why the runner could not read a source again. */
export type ReadProblemCode =
  | "not_found"
  | "outside_root"
  | "not_a_file"
  | "too_large"
  | "not_text"
  | "not_utf8"
  | "not_allowed"
  | "avoided_site"
  | "private_address"
  | "redirect"
  | "http_status"
  | "timeout"
  | "not_read_only"
  | "tool_error"
  | "too_little_text"
  | "failed";

export interface ReadProblem {
  readonly code: ReadProblemCode;
  readonly message: string;
}

/** A source's text as the runner read it, or why it could not. */
export type ReadResult = { readonly text: string } | { readonly problem: ReadProblem };

/** Largest source the runner reads, in bytes. */
export const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

export function readProblem(code: ReadProblemCode, message: string): ReadResult {
  return { problem: { code, message } };
}
