import { globSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { defaultClientConditions, defaultServerConditions } from "vite";
import { configDefaults } from "vitest/config";

/** Export condition that resolves workspace packages to their TypeScript source. */
export const SOURCE_CONDITION = "@learn-rig/source";

/**
 * Resolve options shared by every Vitest project. Vite replaces its default
 * conditions when `conditions` is set, so the defaults are spread back in.
 */
export const sourceResolve = {
  resolve: { conditions: [SOURCE_CONDITION, ...defaultClientConditions] },
  ssr: { resolve: { conditions: [SOURCE_CONDITION, ...defaultServerConditions] } },
};

// All projects share one worker pool, capped by this limit. On Windows, git subprocesses from
// too many parallel workers slow each other until integration tests time out, so the cap is
// half the cores, from 4 to 8 (8 keeps the slowest git test under half its timeout on 16 cores).
export const workerLimits =
  process.platform === "win32" && availableParallelism() > 4
    ? { maxWorkers: Math.max(4, Math.min(8, Math.floor(availableParallelism() / 2))) }
    : {};

/**
 * Set by `vitest.unit.config.ts` (`pnpm test:unit`) before Vitest loads the project configs:
 * leave out the test files that run real git.
 */
export const UNIT_ONLY_ENV = "LEARN_RIG_UNIT_ONLY";

/** The tag of test files that run real git in temporary repositories (slow on Windows). */
export const GIT_TAG = "git";

const tags = [
  {
    name: GIT_TAG,
    description: "Runs real git in temporary repositories. `pnpm test:unit` leaves these out.",
  },
];

/** Same pattern Vitest reads `@module-tag` comments with. */
const MODULE_TAG = /(?:\/\/|\*)\s*@module-tag\s+([\w\-/]+)\b/g;

/** Project-relative paths of the project's test files tagged as git tests. */
function gitTaggedFiles(projectDir: string): string[] {
  return globSync("**/*.test.{ts,tsx}", {
    cwd: projectDir,
    exclude: ["**/node_modules/**", "**/dist/**"],
  })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) =>
      [...readFileSync(`${projectDir}/${path}`, "utf8").matchAll(MODULE_TAG)].some(
        (match) => match[1] === GIT_TAG,
      ),
    );
}

const UNIT_GUARD = fileURLToPath(new URL("./scripts/test-support/unit-guard.ts", import.meta.url));

/**
 * Test options every project shares: the worker limit, the test tags and, in a unit run
 * (`pnpm test:unit`), the git-tagged files left out plus a guard that fails any other test
 * that starts git. Files are left out by path, so Vitest never loads them; `--tags-filter`
 * would still import each one.
 */
export function sharedTest(
  projectUrl: string,
  own: { readonly exclude?: readonly string[]; readonly setupFiles?: readonly string[] } = {},
) {
  const unitOnly = process.env[UNIT_ONLY_ENV] === "1";
  const projectDir = fileURLToPath(new URL(".", projectUrl));
  return {
    ...workerLimits,
    tags,
    exclude: [
      ...configDefaults.exclude,
      ...(own.exclude ?? []),
      ...(unitOnly ? gitTaggedFiles(projectDir) : []),
    ],
    setupFiles: [...(own.setupFiles ?? []), ...(unitOnly ? [UNIT_GUARD] : [])],
  };
}
