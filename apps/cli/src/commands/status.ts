import {
  countDiagnostics,
  loadRig,
  loggedRequests,
  nextPhase,
  phaseStates,
  rigCoverage,
  siteRequests,
  unwrittenLessons,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader, toPathPlatform } from "@learn-rig/contract/node";
import { OPS } from "@learn-rig/runner";
import { homeLayout, latestBuild } from "@learn-rig/store";
import type { Command } from "commander";
import { UsageError } from "../errors.js";
import { createDbFlagSource, currentFlags, type FlagSource } from "../flags.js";
import { readRigLibrary } from "../home.js";
import type { CliIo } from "../main.js";
import { resolveRig } from "../resolve-rig.js";
import { formatStatus, type StatusReport } from "../status-print.js";

interface StatusOptions {
  readonly json?: boolean;
  readonly track?: string;
}

async function status(
  rigArg: string,
  options: StatusOptions,
  io: CliIo,
  flagSource?: FlagSource,
): Promise<void> {
  const library = await readRigLibrary(io);
  const path = await resolveRig(rigArg, io, library.config, library);
  const loaded = await loadRig(await createFsReader(path));
  const rig = loaded.rig;
  if (rig === undefined) {
    throw new UsageError(`could not load ${rigArg}; run rig validate ${rigArg}`);
  }
  const coverage = rigCoverage(rig);
  const track = options.track;
  if (track !== undefined && !coverage.tracks.some(({ id }) => id === track)) {
    throw new UsageError(`unknown track "${track}"`);
  }
  const phases = phaseStates(rig, coverage, { availableOps: Object.keys(OPS) });
  const { id, uuid, title } = rig.manifest;
  const shown = track === undefined ? coverage : rigCoverage(rig, track);
  const { jobs } = homeLayout(library.home.path, toPathPlatform(process.platform));
  const unwritten = unwrittenLessons(await latestBuild(jobs, uuid), shown);
  const inTrack = new Set(shown.tracks.flatMap(({ nodes }) => nodes.map((node) => node.id)));
  const report: StatusReport = {
    rig: { id, uuid, title, path },
    coverage: shown,
    siteRequests: siteRequests(rig, loggedRequests(unwritten)).flatMap((view) => {
      const lessons = view.lessons.filter(({ node }) => inTrack.has(node));
      return lessons.length === 0 ? [] : [{ ...view, lessons }];
    }),
    unwritten,
    phases,
    next: nextPhase(phases)?.id ?? null,
    flags: currentFlags(
      await (flagSource ?? createDbFlagSource(library.home.path)).open(uuid),
      rig,
      track,
    ),
    diagnostics: countDiagnostics([...loaded.diagnostics, ...validateRig(rig)]),
  };
  const plain = io.stdout.isTTY !== true || io.env.NO_COLOR !== undefined || io.env.TERM === "dumb";
  io.stdout.write(
    options.json === true
      ? `${JSON.stringify(report, null, 2)}\n`
      : formatStatus(report, rigArg, plain),
  );
}

export function registerStatus(program: Command, io: CliIo, flags?: FlagSource): void {
  program
    .command("status")
    .description("show lesson coverage and phase progress")
    .argument("<rig>", "rig id or folder")
    .option("--track <id>", "show coverage for one track")
    .option("--json", "print coverage and phase progress as JSON")
    .action((rigArg: string, options: StatusOptions) => status(rigArg, options, io, flags));
}
