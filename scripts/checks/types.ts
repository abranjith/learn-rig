import { z } from "zod";

export const CHECK_NAMES = [
  "dependencies",
  "domain-terms",
  "personal-paths",
  "raw-style",
  "skills",
  "subprocess",
  "vocabulary",
] as const;

export const checkNameSchema = z.enum(CHECK_NAMES);
export type CheckName = z.infer<typeof checkNameSchema>;

/** One rule violation, as printed by `pnpm check` and emitted by `pnpm check --json`. */
export const violationSchema = z.object({
  check: checkNameSchema,
  /** Repository-relative path with forward slashes. */
  file: z.string().min(1),
  /** 1-based line number; 0 for rules that apply to a whole file or package. */
  line: z.number().int().nonnegative(),
  match: z.string(),
  message: z.string().min(1),
});
export type Violation = z.infer<typeof violationSchema>;

/** A file handed to a text checker. */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** Splits text into lines, accepting both LF and CRLF line endings. */
export function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

/** Normalizes a path to forward slashes so checks behave the same on Windows and POSIX. */
export function toPosixPath(path: string): string {
  return path.replaceAll("\\", "/");
}

/** Raised for problems with the checks themselves (bad config or usage): exit code 2. */
export class CheckSetupError extends Error {
  override readonly name = "CheckSetupError";
}
