import { coursePlan, courseUpdate, loadRig, sortDiagnostics } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import type { Command } from "commander";
import { planText } from "../course-text.js";
import { OpFailedError } from "../errors.js";
import { readRigLibrary } from "../home.js";
import type { CliIo } from "../main.js";
import { plain } from "../plan-print.js";
import { resolveRig } from "../resolve-rig.js";
import { registerPlanEdit } from "./plan-edit.js";

async function plan(rigArg: string, options: { json?: boolean }, io: CliIo): Promise<void> {
  const library = await readRigLibrary(io);
  const path = await resolveRig(rigArg, io, library.config, library);
  const { rig, diagnostics } = await loadRig(await createFsReader(path));
  const errors = sortDiagnostics(diagnostics).filter(({ severity }) => severity === "error");
  if (rig === undefined || errors.length > 0) {
    const lines = errors.map(
      (d) =>
        `  ${d.file}${d.line === undefined ? "" : `:${d.line}`}  ${d.code}  ${plain(d.message)}`,
    );
    throw new OpFailedError(
      [`the course's files have errors, so its plan can't be shown:`, ...lines].join("\n"),
    );
  }
  const result = coursePlan(rig);
  io.stdout.write(
    options.json === true
      ? `${JSON.stringify({ ...result, update: courseUpdate(rig) }, null, 2)}\n`
      : planText(rig, rigArg, result),
  );
}

/**
 * `rig plan <rig> [--json]`: shows the course's plan. Reads the files; changes nothing.
 * `rig plan edit` changes it.
 */
export function registerPlan(program: Command, io: CliIo): void {
  const command = program
    .command("plan")
    .enablePositionalOptions()
    .description(
      "show a course's outline, sources, sites and build order (`rig plan edit` changes them)",
    )
    .argument("<rig>", "rig id or folder")
    .option("--json", "print the plan as JSON")
    .action((rigArg: string, options: { json?: boolean }) => plan(rigArg, options, io));
  registerPlanEdit(command, io);
}
