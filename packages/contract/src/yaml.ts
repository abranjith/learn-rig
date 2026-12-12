import { isNode, LineCounter, parseDocument } from "yaml";
import type { z } from "zod";
import { type Diagnostic, type DocPath, error, formatPath } from "./diagnostics.js";

/** Finds the 1-based line of a path inside a parsed file, falling back to the nearest parent. */
export type Locator = (path: DocPath) => number | undefined;

export interface ParsedYaml {
  readonly value: unknown;
  readonly locate: Locator;
}

/** Most YAML aliases a file may expand; stops "billion laughs" files. */
const MAX_ALIASES = 100;

/**
 * Parses a YAML file safely (core schema, unique keys, bounded aliases). Never throws:
 * syntax problems come back as `yaml.syntax` diagnostics.
 */
export function parseYaml(
  file: string,
  text: string,
): { parsed?: ParsedYaml; diagnostics: Diagnostic[] } {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, {
    lineCounter,
    prettyErrors: true,
    uniqueKeys: true,
    schema: "core",
  });
  const diagnostics: Diagnostic[] = [];
  for (const problem of [...doc.errors]) {
    const line = problem.linePos?.[0]?.line;
    const message = problem.message.split("\n")[0] ?? problem.message;
    diagnostics.push(error("yaml.syntax", file, "(root)", `invalid YAML: ${message}`, line));
  }
  if (diagnostics.length > 0) {
    return { diagnostics };
  }
  let value: unknown;
  try {
    value = doc.toJS({ maxAliasCount: MAX_ALIASES });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return {
      diagnostics: [error("yaml.syntax", file, "(root)", `invalid YAML: ${message}`)],
    };
  }
  const locate: Locator = (path) => {
    for (let depth = path.length; depth >= 0; depth -= 1) {
      const node = doc.getIn(path.slice(0, depth), true);
      if (isNode(node) && node.range) {
        return lineCounter.linePos(node.range[0]).line;
      }
    }
    return undefined;
  };
  return { parsed: { value, locate }, diagnostics };
}

/** Converts Zod issues into diagnostics, with the line of each path when it can be found. */
export function issuesToDiagnostics(
  file: string,
  issues: readonly z.core.$ZodIssue[],
  locate: Locator,
  options: {
    code?: string;
    prefix?: DocPath;
    codeFor?: (path: DocPath) => string | undefined;
  } = {},
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const prefix = options.prefix ?? [];
  for (const issue of issues) {
    const base = [...prefix, ...issue.path.map((p) => (typeof p === "symbol" ? String(p) : p))];
    const paths: DocPath[] =
      issue.code === "unrecognized_keys" ? issue.keys.map((key) => [...base, key]) : [base];
    for (const path of paths) {
      const code = options.codeFor?.(path) ?? options.code ?? "schema.invalid";
      const message =
        issue.code === "unrecognized_keys"
          ? `unknown field \`${String(path[path.length - 1])}\``
          : issue.message;
      out.push(error(code, file, formatPath(path), message, locate(path)));
    }
  }
  return out;
}
