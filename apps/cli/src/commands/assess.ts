import type { AssessArgs } from "@learn-rig/contract";
import { assessOp } from "@learn-rig/runner";
import { type Command, Option } from "commander";
import type { CliIo } from "../main.js";
import {
  addOpOptions,
  type OpFlags,
  type OpOutput,
  parseNumber,
  runOpCommand,
} from "../op-command.js";

interface AssessOptions extends OpFlags {
  readonly what: AssessArgs["what"];
  readonly track?: string[];
  readonly node?: string;
  readonly level?: string;
  readonly count?: string;
  readonly limit?: string;
  readonly phase?: string;
}

export function runAssess(
  io: CliIo,
  rig: string,
  args: AssessArgs,
  flags: OpFlags,
  output: Pick<OpOutput, "beforeRun" | "afterResult"> = {},
): Promise<void> {
  return runOpCommand(io, assessOp, rig, args, flags, {
    ...output,
    async afterResult(dir, result) {
      const notes = result.tasks
        .filter(({ commit }) => commit !== undefined)
        .flatMap(({ notes }) => notes?.slice(0, 1) ?? []);
      const followUp = await output.afterResult?.(dir, result);
      if (followUp !== undefined) notes.push(followUp);
      return notes.join("\n") || undefined;
    },
  });
}

export function registerAssess(program: Command, io: CliIo): void {
  const command = program
    .command("assess")
    .description("add practice grounded in written lessons")
    .argument("<rig>", "rig id or folder")
    .addOption(
      new Option("--what <kind>", "practice to add")
        .choices(["cards", "scenarios"])
        .makeOptionMandatory(),
    )
    .option(
      "--track <id>",
      "include a track (repeat to include more)",
      (track, tracks: string[] = []) => [...tracks, track],
    )
    .option("--node <id>", "assess only this node")
    .option("--level <L>", "depth level")
    .option("--count <n>", "target number of active scenarios")
    .option("--limit <n>", "maximum number of tasks");
  command.addOption(new Option("--phase <id>", "record the curriculum phase").hideHelp());
  addOpOptions(command, { agent: true }).action((rig: string, options: AssessOptions) => {
    const { what, track, node, level } = options;
    const count = parseNumber(options.count, "--count", true);
    const limit = parseNumber(options.limit, "--limit", true);
    return runAssess(
      io,
      rig,
      {
        what,
        ...(track === undefined ? {} : { tracks: track }),
        ...(node === undefined ? {} : { node }),
        ...(level === undefined ? {} : { level }),
        ...(count === undefined ? {} : { count }),
        ...(limit === undefined ? {} : { limit }),
        ...(options.phase === undefined ? {} : { phase: options.phase }),
      },
      options,
    );
  });
}
