import { parseArgs } from "node:util";
import { z } from "zod";
import {
  checkDependencies,
  dependencyRulesSchema,
  type WorkspaceManifest,
} from "./dependencies.ts";
import { checkDomainTerms, domainTermsConfigSchema } from "./domain-terms.ts";
import { checkPersonalPaths } from "./personal-paths.ts";
import { checkRawStyle, styleRulesSchema } from "./raw-style.ts";
import { checkSkills, readSkills } from "./skills.ts";
import { checkSubprocess } from "./subprocess.ts";
import {
  type CheckName,
  CheckSetupError,
  type SourceFile,
  toPosixPath,
  type Violation,
} from "./types.ts";
import { checkVocabulary, vocabularySchema } from "./vocabulary.ts";

/** Everything the check runner reads from or writes to the outside world. */
export interface CheckDeps {
  listSkillFolders?(): Promise<string[]>;
  readTargets?(): Promise<import("../skills/sync.ts").Target[]>;
  /** All files below a directory including ignored copies, with POSIX paths. */
  listTree(dir: string): Promise<string[]>;
  readBytes(path: string): Promise<Uint8Array>;
  /** Repository-relative paths of tracked and untracked, non-ignored files. */
  listFiles(): Promise<readonly string[]>;
  /** File text, or undefined when the file no longer exists. */
  readText(path: string): Promise<string | undefined>;
  /** Parsed JSON of a file in scripts/checks/config/. */
  loadConfig(name: string): Promise<unknown>;
  readonly stdout: { write(chunk: string): unknown };
  readonly stderr: { write(chunk: string): unknown };
}

interface CheckContext {
  deps: CheckDeps;
  readonly files: () => Promise<readonly SourceFile[]>;
  readonly config: <T>(name: string, schema: z.ZodType<T>) => Promise<T>;
}

type CheckFn = (context: CheckContext) => Promise<Violation[]>;

const MANIFEST_PATH = /^(?:packages|apps)\/[^/]+\/package\.json$/;

const manifestSchema = z.object({
  name: z.string().min(1),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});

/** The checks `pnpm check` can run, keyed by name. */
export const CHECKS: Readonly<Partial<Record<CheckName, CheckFn>>> = {
  vocabulary: async ({ files, config }) =>
    checkVocabulary(await files(), await config("vocabulary.json", vocabularySchema)),
  dependencies: async ({ files, config }) => {
    const rules = await config("dependency-rules.json", dependencyRulesSchema);
    const manifests: WorkspaceManifest[] = [];
    for (const file of await files()) {
      if (!MANIFEST_PATH.test(file.path)) {
        continue;
      }
      const parsed = manifestSchema.safeParse(JSON.parse(file.text));
      if (!parsed.success) {
        throw new CheckSetupError(`${file.path}: ${z.prettifyError(parsed.error)}`);
      }
      manifests.push({ path: file.path, text: file.text, ...parsed.data });
    }
    return checkDependencies(manifests, rules);
  },
  "domain-terms": async ({ files, config }) =>
    checkDomainTerms(await files(), await config("domain-terms.json", domainTermsConfigSchema)),
  "personal-paths": async ({ files }) => checkPersonalPaths(await files()),
  "raw-style": async ({ files, config }) =>
    checkRawStyle(await files(), await config("style-rules.json", styleRulesSchema)),
  skills: async ({ deps }) => checkSkills(await readSkills(deps)),
  subprocess: async ({ files }) => checkSubprocess(await files()),
};

/** Formats one violation as a single human-readable line. */
export function formatViolation(violation: Violation): string {
  const location = violation.line > 0 ? `${violation.file}:${violation.line}` : violation.file;
  return `${location}  [${violation.check}] ${violation.message} (${violation.match})`;
}

const USAGE = "Usage: pnpm check [--json] [check-name …]";

/**
 * Runs the selected checks (all when none are named) and returns the exit code:
 * 0 clean, 1 violations found, 2 bad usage or configuration.
 */
export async function main(argv: readonly string[], deps: CheckDeps): Promise<number> {
  let json = false;
  let names: string[] = [];
  try {
    const parsed = parseArgs({
      args: [...argv],
      options: { json: { type: "boolean", default: false } },
      allowPositionals: true,
      strict: true,
    });
    json = parsed.values.json;
    names = parsed.positionals;
  } catch (error) {
    deps.stderr.write(`${error instanceof Error ? error.message : String(error)}\n${USAGE}\n`);
    return 2;
  }

  const available = Object.keys(CHECKS) as CheckName[];
  const unknown = names.filter((name) => !available.includes(name as CheckName));
  if (unknown.length > 0) {
    deps.stderr.write(`Unknown check: ${unknown.join(", ")}. Available: ${available.join(", ")}\n`);
    return 2;
  }
  const selected = names.length > 0 ? (names as CheckName[]) : available;

  let cachedFiles: Promise<readonly SourceFile[]> | undefined;
  const context: CheckContext = {
    deps,
    files: () => {
      cachedFiles ??= readAll(deps);
      return cachedFiles;
    },
    config: async (name, schema) => {
      const parsed = schema.safeParse(await deps.loadConfig(name));
      if (!parsed.success) {
        throw new CheckSetupError(
          `scripts/checks/config/${name}: ${z.prettifyError(parsed.error)}`,
        );
      }
      return parsed.data;
    },
  };

  const violations: Violation[] = [];
  try {
    for (const name of selected) {
      const check = CHECKS[name];
      if (check !== undefined) {
        violations.push(...(await check(context)));
      }
    }
  } catch (error) {
    if (error instanceof CheckSetupError || error instanceof SyntaxError) {
      deps.stderr.write(`Check configuration error: ${error.message}\n`);
      return 2;
    }
    throw error;
  }

  if (json) {
    deps.stdout.write(`${JSON.stringify(violations, null, 2)}\n`);
  } else if (violations.length === 0) {
    deps.stdout.write(`All checks passed (${selected.join(", ")}).\n`);
  } else {
    for (const violation of violations) {
      deps.stdout.write(`${formatViolation(violation)}\n`);
    }
    deps.stdout.write(`\n${violations.length} violation(s) found.\n`);
  }
  return violations.length === 0 ? 0 : 1;
}

async function readAll(deps: CheckDeps): Promise<readonly SourceFile[]> {
  const files: SourceFile[] = [];
  for (const path of await deps.listFiles()) {
    const text = await deps.readText(path);
    if (text !== undefined) {
      files.push({ path: toPosixPath(path), text });
    }
  }
  return files;
}
