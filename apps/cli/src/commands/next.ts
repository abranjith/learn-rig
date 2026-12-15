import {
  levelId,
  levelIndex,
  loadRig,
  nextArgsSchema,
  nextPhase,
  type PhaseState,
  phaseStates,
  type Rig,
  rigCoverage,
} from "@learn-rig/contract";
import {
  createGitRefReader,
  createJobIdFactory,
  findRepoRoot,
  OPS,
  resolveCommit,
  rigPathInRepo,
} from "@learn-rig/runner";
import { gitInitSetting, readConfig } from "@learn-rig/store";
import type { Command } from "commander";
import { PreconditionError, UsageError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CliIo } from "../main.js";
import {
  addOpOptions,
  applyGitConsent,
  gitEnvOf,
  type OpFlags,
  parseNumber,
} from "../op-command.js";
import { resolveRig } from "../resolve-rig.js";
import { runAssess } from "./assess.js";
import { runAuthor } from "./author.js";

interface NextOptions extends OpFlags {
  readonly limit?: string;
}

async function loadHead(rigDir: string, root: string): Promise<Rig> {
  const commit = await resolveCommit(root, "HEAD");
  if (commit === null) throw new PreconditionError("commit the rig before running rig next");
  const reader = createGitRefReader({
    repoRoot: root,
    rigPath: await rigPathInRepo(root, rigDir),
    commit,
  });
  const { rig } = await loadRig(reader);
  if (rig === undefined)
    throw new UsageError("could not load the rig at HEAD; check rig.yaml with rig validate");
  return rig;
}

function statesFor(rig: Rig): PhaseState[] {
  return phaseStates(rig, rigCoverage(rig), { availableOps: Object.keys(OPS) });
}

function lowerPhase(states: readonly PhaseState[], phase: PhaseState): PhaseState | undefined {
  const depth = phase.args.level === undefined ? undefined : levelIndex(phase.args.level);
  if (depth === undefined || depth === 0) return undefined;
  return states.find(
    (candidate) =>
      candidate.op === "author" &&
      candidate.args.bridgesOnly !== true &&
      candidate.args.level === levelId(depth - 1) &&
      (phase.args.tracks === undefined ||
        candidate.args.tracks === undefined ||
        phase.args.tracks.some((track) => candidate.args.tracks?.includes(track))),
  );
}

function formatPhase(phase: PhaseState): string {
  return `phase ${phase.id}: ${phase.title} (${phase.done}/${phase.total})`;
}

async function runNext(rigArg: string, flags: NextOptions, io: CliIo): Promise<void> {
  const parsed = nextArgsSchema.safeParse({ limit: parseNumber(flags.limit, "--limit", true) });
  if (!parsed.success) throw new UsageError("--limit must be a whole number from 1 to 500");
  const { home } = await homeFor(io);
  const config = await readConfig(home.path);
  const rigDir = await resolveRig(rigArg, io, config);
  let root = await findRepoRoot(rigDir);
  let opFlags: OpFlags = flags;
  if (root === null) {
    const proceed = await applyGitConsent({
      io,
      rigDir,
      flags,
      setting: gitInitSetting(config),
      gitEnv: gitEnvOf(io.env),
      newJobId: createJobIdFactory(),
    });
    if (!proceed) return;
    root = await findRepoRoot(rigDir);
    if (root === null) {
      throw new PreconditionError(
        "the rig needs a git repository. Pass --git-init or run rig config set git-init always",
      );
    }
    opFlags = { ...flags, gitInit: false };
  }
  const repoRoot = root;
  const rig = await loadHead(rigDir, repoRoot);
  if (rig.curriculum?.status !== "approved") {
    throw new PreconditionError(`the curriculum is not approved; run rig approve ${rigArg}`);
  }
  const states = statesFor(rig);
  const phase = nextPhase(states);
  if (phase === undefined) {
    io.stdout.write(
      flags.json === true
        ? `${JSON.stringify({ phase: null, state: "done" }, null, 2)}\n`
        : `every phase is done\nRun rig review ${rigArg}, or add phases in rig.yaml.\n`,
    );
    return;
  }
  if (phase.state === "unsupported") {
    throw new PreconditionError(
      `the next phase, "${phase.id}" (${phase.op}), needs rig ${phase.op}, which this version of learn-rig does not have yet`,
    );
  }
  if (phase.state === "waiting") {
    const lower = phase.op === "author" ? lowerPhase(states, phase) : undefined;
    throw new PreconditionError(
      `the next phase, "${phase.id}", is ${phase.reason ?? "waiting"}${lower === undefined ? "" : ` (phase "${lower.id}" writes it)`}`,
    );
  }
  const { level, tracks, bridgesOnly, what } = phase.args;
  const output = {
    async beforeRun() {
      if (flags.json !== true) io.stdout.write(`${formatPhase(phase)}\n`);
    },
    async afterResult() {
      const currentStates = statesFor(await loadHead(rigDir, repoRoot));
      const current = currentStates.find(({ id }) => id === phase.id);
      const next = nextPhase(currentStates);
      const progress = current === undefined ? [] : [`${formatPhase(current)} - ${current.state}`];
      return [...progress, next === undefined ? "every phase is done" : `next: ${next.id}`].join(
        "\n",
      );
    },
  };
  if (phase.op === "assess") {
    if (what === undefined) throw new UsageError(`phase "${phase.id}" names no what; fix rig.yaml`);
    await runAssess(
      io,
      rigDir,
      { what, tracks, level, phase: phase.id, limit: parsed.data.limit },
      opFlags,
      output,
    );
    return;
  }
  if (level === undefined) throw new UsageError(`phase "${phase.id}" names no level; fix rig.yaml`);
  await runAuthor(
    io,
    rigDir,
    {
      level,
      tracks,
      bridgesOnly: bridgesOnly ?? false,
      regenerate: false,
      phase: phase.id,
      limit: parsed.data.limit,
    },
    opFlags,
    output,
  );
}

export function registerNext(program: Command, io: CliIo): void {
  const command = program
    .command("next")
    .description("run the first unfinished phase in the committed phase plan")
    .argument("<rig>", "rig id or folder")
    .option("--limit <n>", "maximum number of tasks");
  addOpOptions(command, { agent: true }).action((rigArg: string, flags: NextOptions) =>
    runNext(rigArg, flags, io),
  );
}
