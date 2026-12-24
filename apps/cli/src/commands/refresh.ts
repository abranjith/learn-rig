import { blockedSites, loadRig, type RefreshArgs, refreshArgsSchema } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import {
  checkRefreshScope,
  checkSources,
  citedRecords,
  createSourceReaders,
  dryRunJob,
  planRefresh,
  type RefreshPreviewReport,
  refreshOp,
  refreshPreview,
  refreshReport,
} from "@learn-rig/runner";
import type { Command } from "commander";
import { UsageError } from "../errors.js";
import { readRigLibrary } from "../home.js";
import { type CliIo, readCliVersion } from "../main.js";
import {
  addOpOptions,
  canPrompt,
  errorFor,
  type OpFlags,
  parseNumber,
  prepareOpRun,
  runOpCommand,
  runPreparedOp,
  withCliErrors,
} from "../op-command.js";
import { printRefreshCheck, printRefreshPreview, rewriteQuestion } from "../refresh-print.js";
import { resolveRig } from "../resolve-rig.js";

interface RefreshOptions extends OpFlags {
  readonly track?: string;
  readonly node?: string;
  readonly checkOnly?: boolean;
  readonly includeUnreadable?: boolean;
  readonly limit?: string;
  readonly yes?: boolean;
  readonly expect?: string;
}

async function checkWorkingTree(
  io: CliIo,
  rigArg: string,
  args: RefreshArgs,
  flags: OpFlags,
): Promise<void> {
  const library = await readRigLibrary(io);
  const dir = await resolveRig(rigArg, io, library.config, library);
  let rig: Awaited<ReturnType<typeof loadRig>>["rig"];
  try {
    ({ rig } = await loadRig(await createFsReader(dir)));
  } catch (cause) {
    throw new UsageError(`could not load ${rigArg}; run rig validate ${rigArg}`, { cause });
  }
  if (rig === undefined)
    throw new UsageError(`could not load ${rigArg}; run rig validate ${rigArg}`);
  const problems = checkRefreshScope(args, rig);
  if (problems.length > 0) throw new UsageError(problems.join("\n"));
  const scope = citedRecords(rig, args);
  const version = readCliVersion();
  const readers = createSourceReaders({
    policy: rig.manifest.sourcePolicy,
    blocked: blockedSites(rig),
    registry: library.config.sources,
    userAgent: `learn-rig/${version}`,
    clientVersion: version,
    signal: io.signal,
    ...(io.services?.fetch === undefined ? {} : { fetch: io.services.fetch }),
  });
  try {
    const checks = await checkSources({ cited: scope.cited, readers, signal: io.signal });
    const found = refreshReport(scope, checks, args.includeUnreadable);
    const tasks = planRefresh(rig, found.affected, args.limit);
    const { digest, rewrite } = await refreshPreview(rig, checks, found, tasks);
    const report: RefreshPreviewReport = { ...found, digest, rewrite };
    io.stdout.write(
      `${flags.json === true ? JSON.stringify(report, null, 2) : printRefreshCheck(report, rigArg)}\n`,
    );
  } finally {
    await readers.close();
  }
}

const AFTER_REFRESH = (rigArg: string) => ({
  async afterResult(
    _dir: string,
    { tasks }: { tasks: readonly { commit?: string; notes?: readonly string[] }[] },
  ) {
    const lines = tasks
      .filter(({ commit }) => commit !== undefined)
      .flatMap(({ notes }) => notes ?? []);
    if (lines.length === 0) return undefined;
    return [
      ...lines,
      `Check progress with rig status ${rigArg}, or mark lessons with rig review ${rigArg}.`,
    ].join("\n");
  },
});

/** Shows what a refresh would rewrite and rewrites exactly that, once the learner agrees. */
async function askAndRewrite(
  io: CliIo,
  rigArg: string,
  args: RefreshArgs,
  flags: OpFlags,
): Promise<void> {
  const run = await prepareOpRun(io, { agent: true }, rigArg, flags);
  if (run === undefined) return;
  const { rigDir, options, json } = run;
  const { onPlan: _onPlan, ...env } = run.env;
  const { jobId: _jobId, ...checkOptions } = options;
  const dry = await withCliErrors(() => dryRunJob(refreshOp, rigDir, args, checkOptions, env));
  if (dry.exitCode !== 0) throw errorFor(dry.exitCode, dry.problems.join("\n"));
  const report = dry.planReport as RefreshPreviewReport;
  io.stdout.write(`${json ? JSON.stringify(report, null, 2) : printRefreshPreview(report)}\n`);
  if (report.rewrite.length === 0) return;
  if (!canPrompt(io, flags) || io.prompter === undefined) {
    throw errorFor(
      3,
      "nothing was rewritten; add --yes to rewrite these lessons without being asked",
    );
  }
  if (!(await io.prompter.confirm(rewriteQuestion(report), { default: false }))) {
    io.stdout.write("Nothing was rewritten.\n");
    return;
  }
  // The sources are read once more, so only what was shown is ever rewritten.
  const agreed = { ...args, expect: report.digest };
  await runPreparedOp(io, refreshOp, { ...run, env }, agreed, flags, AFTER_REFRESH(rigArg));
}

export function registerRefresh(program: Command, io: CliIo): void {
  const command = program
    .command("refresh")
    .description("check cited sources and regenerate affected lessons")
    .argument("<rig>", "rig id or folder")
    .option("--track <id>", "check only this track")
    .option("--node <id>", "check only this node")
    .option("--check-only", "report source changes without regenerating lessons")
    .option("--include-unreadable", "include lessons and overlays that cite unreadable sources")
    .option("--limit <n>", "maximum number of regeneration tasks")
    .option("--yes", "rewrite the affected lessons without asking")
    .option("--expect <digest>", "rewrite only when the list is still the one with this digest");
  addOpOptions(command, { agent: true }).action(async (rigArg: string, flags: RefreshOptions) => {
    const parsed = refreshArgsSchema.safeParse({
      track: flags.track,
      node: flags.node,
      checkOnly: flags.checkOnly,
      includeUnreadable: flags.includeUnreadable,
      limit: parseNumber(flags.limit, "--limit", true),
      expect: flags.expect,
    });
    if (!parsed.success)
      throw new UsageError(parsed.error.issues.map(({ message }) => message).join("\n"));
    if (parsed.data.checkOnly && flags.jobId === undefined) {
      await checkWorkingTree(io, rigArg, parsed.data, flags);
      return;
    }
    const { checkOnly, expect } = parsed.data;
    if (checkOnly || expect !== undefined || flags.yes === true || flags.dryRun === true) {
      await runOpCommand(io, refreshOp, rigArg, parsed.data, flags, AFTER_REFRESH(rigArg));
    } else {
      await askAndRewrite(io, rigArg, parsed.data, flags);
    }
  });
}
