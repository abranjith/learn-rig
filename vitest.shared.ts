import { availableParallelism } from "node:os";
import { defaultClientConditions, defaultServerConditions } from "vite";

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

// Vitest schedules projects by their own worker limits. Parallel Git subprocesses
// on high-core Windows hosts can otherwise exhaust integration test timeouts.
export const workerLimits =
  process.platform === "win32" && availableParallelism() > 4 ? { maxWorkers: 4 } : {};
