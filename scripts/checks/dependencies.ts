import { z } from "zod";
import type { Violation } from "./types.ts";

export const dependencyRulesSchema = z.object({
  $comment: z.string().optional(),
  allowed: z.record(z.string(), z.array(z.string())),
  forbidden: z.record(z.string(), z.record(z.string(), z.string())).default({}),
});
export type DependencyRules = z.infer<typeof dependencyRulesSchema>;

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies"] as const;

/** The parts of a workspace package manifest the check reads. */
export interface WorkspaceManifest {
  /** Repository-relative path of the package.json file. */
  readonly path: string;
  readonly name: string;
  readonly dependencies?: Readonly<Record<string, string>> | undefined;
  readonly devDependencies?: Readonly<Record<string, string>> | undefined;
  readonly peerDependencies?: Readonly<Record<string, string>> | undefined;
  /** Raw manifest text, used only to report line numbers. */
  readonly text?: string | undefined;
}

function lineOf(text: string | undefined, needle: string): number {
  if (text === undefined) {
    return 0;
  }
  const index = text.split(/\r?\n/).findIndex((line) => line.includes(needle));
  return index + 1;
}

/**
 * Checks that every workspace package depends only on the workspace packages its rules allow,
 * that every package has rules, and that no rule names a package that does not exist.
 * Pure: the caller loads manifests and rules.
 */
export function checkDependencies(
  manifests: readonly WorkspaceManifest[],
  rules: DependencyRules,
): Violation[] {
  const violations: Violation[] = [];
  const workspaceNames = new Set(manifests.map((manifest) => manifest.name));

  for (const manifest of manifests) {
    const allowed = rules.allowed[manifest.name];
    if (allowed === undefined) {
      violations.push({
        check: "dependencies",
        file: manifest.path,
        line: lineOf(manifest.text, '"name"'),
        match: manifest.name,
        message: `Package ${manifest.name} has no entry in scripts/checks/config/dependency-rules.json; add one listing the workspace packages it may depend on.`,
      });
      continue;
    }
    const forbidden = rules.forbidden[manifest.name] ?? {};
    for (const field of DEPENDENCY_FIELDS) {
      for (const dependency of Object.keys(manifest[field] ?? {})) {
        if (!workspaceNames.has(dependency) || allowed.includes(dependency)) {
          continue;
        }
        const reason =
          forbidden[dependency] ??
          `${manifest.name} may depend only on: ${allowed.length > 0 ? allowed.join(", ") : "(no workspace packages)"} (plan §7).`;
        violations.push({
          check: "dependencies",
          file: manifest.path,
          line: lineOf(manifest.text, `"${dependency}"`),
          match: `${field}: ${dependency}`,
          message: `${manifest.name} must not depend on ${dependency}. ${reason}`,
        });
      }
    }
  }

  for (const name of Object.keys(rules.allowed)) {
    if (!workspaceNames.has(name)) {
      violations.push({
        check: "dependencies",
        file: "scripts/checks/config/dependency-rules.json",
        line: 0,
        match: name,
        message: `Dependency rules name ${name}, but no workspace package has that name; remove or rename the entry.`,
      });
    }
  }

  return violations;
}
