import type { AuthorArgs } from "@learn-rig/contract";
import { authorOp } from "@learn-rig/runner";
import { type Command, Option } from "commander";
import type { CliIo } from "../main.js";
import {
  addOpOptions,
  type OpFlags,
  type OpOutput,
  parseNumber,
  runOpCommand,
} from "../op-command.js";

interface AuthorOptions extends OpFlags {
  readonly level: string;
  readonly track?: string[];
  readonly node?: string;
  readonly bridgesOnly?: boolean;
  readonly regenerate?: boolean;
  readonly limit?: string;
  readonly phase?: string;
}

export function runAuthor(
  io: CliIo,
  rig: string,
  args: AuthorArgs,
  flags: OpFlags,
  output: Pick<OpOutput, "beforeRun" | "afterResult"> = {},
): Promise<void> {
  return runOpCommand(io, authorOp, rig, args, flags, {
    ...output,
    async afterResult(dir, result) {
      const notes = result.tasks
        .filter((task) => task.commit !== undefined)
        .flatMap((task) => task.notes ?? []);
      if (result.commits > 0) {
        notes.push(
          `Check progress with rig status ${rig}, or mark lessons with rig review ${rig}.`,
        );
      }
      const next = await output.afterResult?.(dir, result);
      if (next !== undefined) notes.push(next);
      return notes.length === 0 ? undefined : notes.join("\n");
    },
  });
}

export function registerAuthor(program: Command, io: CliIo): void {
  const command = program
    .command("author")
    .description("write lessons and question pools for approved topics")
    .argument("<rig>", "rig id or folder")
    .requiredOption("--level <L>", "depth level to write")
    .option(
      "--track <id>",
      "include a track (repeat to include more)",
      (track, tracks: string[] = []) => [...tracks, track],
    )
    .option("--node <id>", "write only this node")
    .option("--bridges-only", "write only bridge overlays and bridge questions")
    .option("--regenerate", "rewrite lessons (or overlays with --bridges-only)")
    .option("--limit <n>", "maximum number of tasks");
  command.addOption(new Option("--phase <id>", "record the curriculum phase").hideHelp());
  addOpOptions(command, { agent: true }).action((rig: string, options: AuthorOptions) =>
    runAuthor(
      io,
      rig,
      {
        level: options.level,
        bridgesOnly: options.bridgesOnly ?? false,
        regenerate: options.regenerate ?? false,
        ...(options.track === undefined ? {} : { tracks: options.track }),
        ...(options.node === undefined ? {} : { node: options.node }),
        ...(options.phase === undefined ? {} : { phase: options.phase }),
        limit: parseNumber(options.limit, "--limit", true),
      },
      options,
    ),
  );
}
