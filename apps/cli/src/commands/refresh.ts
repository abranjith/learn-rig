import { blockedSites, loadRig, type RefreshArgs, refreshArgsSchema } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import {
  checkRefreshScope,
  checkSources,
  citedRecords,
  createSourceReaders,
  refreshOp,
  refreshReport,
} from "@learn-rig/runner";
import type { Command } from "commander";
import { UsageError } from "../errors.js";
import { readRigLibrary } from "../home.js";
import { type CliIo, readCliVersion } from "../main.js";
import { addOpOptions, type OpFlags, parseNumber, runOpCommand } from "../op-command.js";
import { printRefreshCheck } from "../refresh-print.js";
import { resolveRig } from "../resolve-rig.js";

interface RefreshOptions extends OpFlags {
  readonly track?: string;
  readonly node?: string;
  readonly checkOnly?: boolean;
  readonly includeUnreadable?: boolean;
  readonly limit?: string;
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
    const report = refreshReport(scope, checks, args.includeUnreadable);
    io.stdout.write(
      `${flags.json === true ? JSON.stringify(report, null, 2) : printRefreshCheck(report, rigArg)}\n`,
    );
  } finally {
    await readers.close();
  }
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
    .option("--limit <n>", "maximum number of regeneration tasks");
  addOpOptions(command, { agent: true }).action(async (rigArg: string, flags: RefreshOptions) => {
    const parsed = refreshArgsSchema.safeParse({
      track: flags.track,
      node: flags.node,
      checkOnly: flags.checkOnly,
      includeUnreadable: flags.includeUnreadable,
      limit: parseNumber(flags.limit, "--limit", true),
    });
    if (!parsed.success)
      throw new UsageError(parsed.error.issues.map(({ message }) => message).join("\n"));
    if (parsed.data.checkOnly) {
      await checkWorkingTree(io, rigArg, parsed.data, flags);
      return;
    }
    await runOpCommand(io, refreshOp, rigArg, parsed.data, flags, {
      async afterResult(_dir, result) {
        const lines = result.tasks
          .filter(({ commit }) => commit !== undefined)
          .flatMap(({ notes }) => notes ?? []);
        if (lines.length === 0) return undefined;
        return [
          ...lines,
          `Check progress with rig status ${rigArg}, or mark lessons with rig review ${rigArg}.`,
        ].join("\n");
      },
    });
  });
}
