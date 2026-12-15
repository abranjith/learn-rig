import { type Diagnostic, error, formatPath, ROOT_FIELD } from "@learn-rig/contract";
import type { z } from "zod";

export function parseStructured<T>(
  output: unknown,
  schema: z.ZodType<T>,
  file: string,
  code: string,
): { value: T } | { diagnostics: Diagnostic[] } {
  if (output === undefined) {
    return {
      diagnostics: [error(`${code}.missing`, file, ROOT_FIELD, "return the structured output")],
    };
  }
  const parsed = schema.safeParse(output);
  if (parsed.success) return { value: parsed.data };
  return {
    diagnostics: parsed.error.issues.map((issue) =>
      error(
        `${code}.invalid`,
        file,
        formatPath(issue.path.map((key) => (typeof key === "number" ? key : String(key)))),
        issue.message,
      ),
    ),
  };
}
