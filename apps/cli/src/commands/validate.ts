import {
  countDiagnostics,
  type Diagnostic,
  loadRig,
  sortDiagnostics,
  type ValidateReport,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { createGitRefReader, findRepoRoot, resolveCommit, rigPathInRepo } from "@learn-rig/runner";
import { readConfig } from "@learn-rig/store";
import type { Command } from "commander";
import { PreconditionError, UsageError, ValidationError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CliIo } from "../main.js";
import { resolveRig } from "../resolve-rig.js";

interface ValidateOptions {
  readonly json?: boolean;
  readonly against?: string;
}

function formatHuman(report: ValidateReport, notes: readonly string[]): string {
  const name =
    report.rig.id === undefined
      ? report.rig.path
      : `${report.rig.id} (${report.rig.uuid ?? "no uuid"})`;
  const { errors, warnings } = report.counts;
  const lines: string[] = [];
  lines.push(
    errors === 0 && warnings === 0
      ? `${name}: valid`
      : `${name}: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`,
  );
  for (const note of notes) {
    lines.push(`  note: ${note}`);
  }
  for (const d of report.diagnostics) {
    const where = d.line === undefined ? d.file : `${d.file}:${d.line}`;
    lines.push(`  ${where}  ${d.field}  ${d.severity}  ${d.code}  ${d.message}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Runs `rig validate`; prints the report and returns it. */
async function validateCommand(rigArg: string, options: ValidateOptions, io: CliIo): Promise<void> {
  const { home } = await homeFor(io);
  const rigDir = await resolveRig(rigArg, io, await readConfig(home.path));
  const loaded = await loadRig(await createFsReader(rigDir));
  const diagnostics: Diagnostic[] = [...loaded.diagnostics];
  const notes: string[] = [];
  let against: ValidateReport["against"];

  let previous: Awaited<ReturnType<typeof loadRig>>["rig"];
  if (options.against !== undefined) {
    const repoRoot = await findRepoRoot(rigDir);
    if (repoRoot === null) {
      throw new PreconditionError(
        `${rigDir} is not inside a git repository, so --against cannot be used`,
      );
    }
    const commit = await resolveCommit(repoRoot, options.against);
    if (commit === null) {
      throw new UsageError(`--against: "${options.against}" does not name a commit`);
    }
    const reader = createGitRefReader({
      repoRoot,
      rigPath: await rigPathInRepo(repoRoot, rigDir),
      commit,
    });
    const listing = await reader.list();
    const existed = listing.files.some((file) => file.path === "rig.yaml");
    if (existed) {
      previous = (await loadRig(reader)).rig;
      if (previous === undefined) {
        notes.push(
          `the rig at ${options.against} could not be loaded; id stability was not checked`,
        );
      }
    } else {
      notes.push(`the rig did not exist at ${options.against}; id stability was not checked`);
    }
    against = { ref: options.against, commit, skipped: previous === undefined };
  }

  if (loaded.rig !== undefined) {
    diagnostics.push(...validateRig(loaded.rig, previous === undefined ? {} : { previous }));
  }
  const sorted = sortDiagnostics(diagnostics);
  const counts = countDiagnostics(sorted);
  const report: ValidateReport = {
    ok: counts.errors === 0,
    rig: {
      path: rigDir,
      ...(loaded.rig === undefined
        ? {}
        : { id: loaded.rig.manifest.id, uuid: loaded.rig.manifest.uuid }),
    },
    compatibility: loaded.compatibility,
    ...(against === undefined ? {} : { against }),
    counts,
    diagnostics: sorted,
  };
  io.stdout.write(
    options.json === true ? `${JSON.stringify(report, null, 2)}\n` : formatHuman(report, notes),
  );
  if (!report.ok) {
    throw new ValidationError(
      `${report.rig.id ?? rigDir} is not valid: ${counts.errors} error${counts.errors === 1 ? "" : "s"}`,
    );
  }
}

/** Registers `rig validate <rig> [--json] [--against <ref>]`. */
export function registerValidate(program: Command, io: CliIo): void {
  program
    .command("validate")
    .description("check a rig against the Rig Contract (no LLM)")
    .argument("<rig>", "rig id, or the rig folder (or its rig.yaml)")
    .option("--json", "print the report as JSON")
    .option("--against <git-ref>", "also check id stability against the rig at this git ref")
    .action(async (rigArg: string, options: ValidateOptions) => {
      await validateCommand(rigArg, options, io);
    });
}
