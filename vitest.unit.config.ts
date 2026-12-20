import { defineConfig } from "vitest/config";
import rootConfig from "./vitest.config.ts";
import { UNIT_ONLY_ENV } from "./vitest.shared.ts";

/**
 * `pnpm test:unit`: every project without the test files tagged `@module-tag git`. Vitest
 * loads the project configs after this file, so they see the flag (see `sharedTest`).
 */
process.env[UNIT_ONLY_ENV] = "1";

export default defineConfig(rootConfig);
