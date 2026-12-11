import { z } from "zod";
import { inScope } from "./glob.ts";
import { type SourceFile, splitLines, type Violation } from "./types.ts";

export const domainTermsConfigSchema = z.object({
  $comment: z.string().optional(),
  terms: z.array(z.string().regex(/^[a-z0-9]+$/, "terms are lowercase letters and digits")).min(1),
  scan: z.array(z.string()).min(1),
  exclude: z.array(z.string()).default([]),
});
export type DomainTermsConfig = z.infer<typeof domainTermsConfigSchema>;

/**
 * Splits a word into lowercase tokens at camelCase and PascalCase boundaries, but never between
 * letters and digits, so `EC2Instance` → `ec2`, `instance` and `s3` stays whole.
 */
export function tokenizeWord(word: string): string[] {
  return word
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(" ")
    .filter((token) => token.length > 0)
    .map((token) => token.toLowerCase());
}

/** Reports domain terms in core source files, one violation per term per line. */
export function checkDomainTerms(
  files: readonly SourceFile[],
  config: DomainTermsConfig,
): Violation[] {
  const terms = new Set(config.terms);
  const violations: Violation[] = [];
  for (const file of files) {
    if (!inScope(file.path, config)) {
      continue;
    }
    splitLines(file.text).forEach((line, index) => {
      const reported = new Set<string>();
      for (const word of line.split(/[^A-Za-z0-9]+/)) {
        for (const token of tokenizeWord(word)) {
          if (terms.has(token) && !reported.has(token)) {
            reported.add(token);
            violations.push({
              check: "domain-terms",
              file: file.path,
              line: index + 1,
              match: word,
              message: `Domain term "${token}" in core code. Keep subject-specific words in rig content or configuration (memory: domain-agnostic core).`,
            });
          }
        }
      }
    });
  }
  return violations;
}
