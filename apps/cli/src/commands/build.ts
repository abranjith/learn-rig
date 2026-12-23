import { buildParts, buildTotals, FIELD_SINCE, rangeExcludesBefore } from "@learn-rig/contract";
import { findRepoRoot, OPS, runBuild } from "@learn-rig/runner";
import { createBuildControl, readBuildControl, removeBuildControl } from "@learn-rig/store";
import type { Command } from "commander";
import { printPlan } from "../build-print.js";
import { PreconditionError, UsageError } from "../errors.js";
import type { CliIo } from "../main.js";
import {
  addOpOptions,
  errorFor,
  type OpFlags,
  parseNumber,
  prepareOpRun,
  withCliErrors,
} from "../op-command.js";
import { plain } from "../plan-print.js";
import { askedFor } from "../status-print.js";
import { loadHead } from "./next.js";

export function registerBuild(program: Command, io: CliIo) {
  const cmd = program
    .command("build")
    .description("write every unfinished part of a course")
    .argument("<rig>", "rig id or folder")
    .option("--approve", "approve a proposed course before building")
    .option("--pause-after-part", "pause after each part, so you can look at it first")
    .option(
      "--max-total-usd <usd>",
      "spending limit for this whole build in US dollars; it pauses before the limit is passed",
    );
  addOpOptions(cmd, { agent: true }).action(
    async (
      name: string,
      flags: OpFlags & { approve?: boolean; pauseAfterPart?: boolean; maxTotalUsd?: string },
    ) => {
      const maxTotalUsd = parseNumber(flags.maxTotalUsd, "--max-total-usd", false);
      if (maxTotalUsd !== undefined && maxTotalUsd <= 0)
        throw new UsageError("--max-total-usd must be a positive number of dollars");
      const run = await prepareOpRun(io, { agent: !flags.dryRun }, name, flags);
      if (!run) return;
      if (!flags.dryRun) {
        const result = await withCliErrors(() =>
          runBuild(
            {
              rigDir: run.rigDir,
              name,
              args: {
                approve: flags.approve === true,
                pauseAfterPart: flags.pauseAfterPart === true,
                ...(maxTotalUsd === undefined ? {} : { maxTotalUsd }),
              },
              options: run.options,
            },
            {
              ...run.env,
              ...(io.services?.time?.sleep ? { sleep: io.services.time.sleep } : {}),
              control: {
                create: (id, control) => createBuildControl(run.layout.builds, id, control),
                read: (id) => readBuildControl(run.layout.builds, id),
                remove: (id) => removeBuildControl(run.layout.builds, id),
              },
            },
          ),
        );
        if (run.json) io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        else {
          for (const warning of result.warnings) io.stdout.write(`${warning}\n`);
          for (const [label, items] of [
            ["Failed", result.failed],
            ["Skipped", result.skipped],
          ] as const) {
            for (const item of items)
              io.stdout.write(
                `${[`${label} ${item.scope}: ${plain(item.message)}`, ...askedFor(item)].join("\n")}\n`,
              );
          }
          io.stdout.write(`${result.message}\n`);
          if (result.buildId && result.commits)
            io.stdout.write(`Undo with rig revert ${result.buildId}\n`);
        }
        if (result.exitCode) throw errorFor(result.exitCode, result.message);
        return;
      }
      const root = await findRepoRoot(run.rigDir);
      if (!root) throw new PreconditionError("Commit the course before building it.");
      const rig = await loadHead(run.rigDir, root);
      const parts = buildParts(rig, { availableOps: Object.keys(OPS) });
      const totals = buildTotals(rig);
      const approved = rig.curriculum?.status === "approved";
      const needsRangeRaise = !rangeExcludesBefore(rig.manifest.contract, FIELD_SINCE.requests);
      io.stdout.write(
        run.json
          ? `${JSON.stringify({ parts, totals, approved, needsRangeRaise }, null, 2)}\n`
          : printPlan(parts, totals),
      );
    },
  );
}
