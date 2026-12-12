import { z } from "zod";

export const severitySchema = z.enum(["error", "warning"]);
export type Severity = z.infer<typeof severitySchema>;

/** One problem found while loading or validating a rig. Also the `rig validate --json` shape. */
export const diagnosticSchema = z.strictObject({
  severity: severitySchema,
  /** Stable dotted code, for example `layer.hunch.missing`. */
  code: z.string().min(1),
  /** Rig-relative path with forward slashes. */
  file: z.string(),
  /** Path inside the file: a YAML path (`tracks[1].nodes[0].id`) or a block path (`beat#b2.cite`). */
  field: z.string(),
  /** 1-based line, when known. */
  line: z.number().int().positive().optional(),
  /** What is wrong and how to fix it. */
  message: z.string().min(1),
});
export type Diagnostic = z.infer<typeof diagnosticSchema>;

/** The field name used when a problem concerns the whole file. */
export const ROOT_FIELD = "(root)";

/** A path into a parsed document. */
export type DocPath = readonly (string | number)[];

/** Formats `["tracks", 1, "nodes", 0, "id"]` as `tracks[1].nodes[0].id`. */
export function formatPath(path: DocPath): string {
  let out = "";
  for (const part of path) {
    if (typeof part === "number") {
      out += `[${part}]`;
    } else {
      out += out === "" ? part : `.${part}`;
    }
  }
  return out === "" ? ROOT_FIELD : out;
}

function make(
  severity: Severity,
  code: string,
  file: string,
  field: string,
  message: string,
  line: number | undefined,
): Diagnostic {
  return line === undefined
    ? { severity, code, file, field, message }
    : { severity, code, file, field, line, message };
}

/** Builds an error diagnostic. */
export function error(
  code: string,
  file: string,
  field: string,
  message: string,
  line?: number,
): Diagnostic {
  return make("error", code, file, field, message, line);
}

/** Builds a warning diagnostic. */
export function warning(
  code: string,
  file: string,
  field: string,
  message: string,
  line?: number,
): Diagnostic {
  return make("warning", code, file, field, message, line);
}

export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}

export function countDiagnostics(diagnostics: readonly Diagnostic[]): {
  errors: number;
  warnings: number;
} {
  let errors = 0;
  for (const d of diagnostics) {
    if (d.severity === "error") {
      errors += 1;
    }
  }
  return { errors, warnings: diagnostics.length - errors };
}

/** Sorts by file, then line (unknown last), then field, then code. Returns a new array. */
export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort(
    (a, b) =>
      compare(a.file, b.file) ||
      (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER) ||
      compare(a.field, b.field) ||
      compare(a.code, b.code),
  );
}

function compare(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}
