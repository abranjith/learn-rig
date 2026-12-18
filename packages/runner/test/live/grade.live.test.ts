import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { afterEach, expect, it } from "vitest";
import { FIXTURES } from "../helpers/temp-repo.js";
import { LIVE_MODEL } from "./scenarios.js";

const workspace = fileURLToPath(new URL("../../../../", import.meta.url));
let root: string | undefined;

afterEach(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

/**
 * FEAT-012 TASK-005, opt-in (`pnpm test:live`): the real agent grades the `aws-mini`
 * calibration cases. It asserts only that every case is graded and parses; the spread is a
 * manual report, printed here for a person to read.
 */
it("grades every aws-mini calibration case with the real agent", async () => {
  root = await mkdtemp(join(tmpdir(), "lr-live-grade-"));
  const rigDir = join(root, "aws-mini");
  await cp(join(FIXTURES, "aws-mini"), rigDir, { recursive: true });
  const run = (args: readonly string[]) =>
    execa(
      process.execPath,
      [
        "--conditions=@learn-rig/source",
        "--import",
        "./scripts/test-support/register-ts.mjs",
        join(workspace, "apps/cli/src/bin.ts"),
        ...args,
      ],
      { cwd: workspace, env: { LEARN_RIG_HOME: join(root ?? "", "home") }, reject: false },
    );
  const table = await run(["grade", rigDir, "--calibrate", "--model", LIVE_MODEL]);
  console.log(table.stdout);
  expect(table.exitCode, table.stderr).toBe(0);
  expect(table.stdout).toContain("Cases graded: 3 of 3");
}, 600_000);
