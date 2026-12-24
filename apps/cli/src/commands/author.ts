import { type AuthorArgs, levelIndex, type Rig, updatePath } from "@learn-rig/contract";
import { authorOp } from "@learn-rig/runner";
import { type Command, Option } from "commander";
import { loadRigAt } from "../course-text.js";
import type { CliIo } from "../main.js";
import {
  addOpOptions,
  type OpFlags,
  type OpOutput,
  parseNumber,
  runOpCommand,
} from "../op-command.js";
import { plain } from "../plan-print.js";

interface AuthorOptions extends OpFlags {
  readonly level: string;
  readonly track?: string[];
  readonly node?: string[];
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
    async beforeRun(dir) {
      await output.beforeRun?.(dir);
      const notes = outsidePlanNotes(await loadRigAt(dir), args, rig);
      // Not part of the JSON output of a script.
      if (notes.length > 0) io.stderr.write(`${notes.join("\n")}\n`);
    },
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

/** One topic is a scope of its own; several share one job. */
function nodeScope(given: readonly string[] = []): Pick<AuthorArgs, "node" | "nodes"> {
  const nodes = [...new Set(given)];
  if (nodes.length === 0) return {};
  return nodes.length === 1 ? { node: nodes[0] } : { nodes };
}

/** Lessons no part plans are still written, so scripts keep working; this says what is better. */
export function outsidePlanNotes(rig: Rig | undefined, args: AuthorArgs, rigArg: string): string[] {
  if (rig === undefined) return [];
  const path = updatePath(rig, { op: "author", args });
  if (path.path !== "plan") return [];
  const depth = rig.manifest.levels[levelIndex(path.level) ?? 0]?.label ?? path.level;
  const titles = new Map(rig.curriculum?.tracks.map(({ id, title }) => [id, title]));
  return path.chapters.map(
    (id) =>
      `note: no part of this rig covers ${plain(depth)} for ${plain(titles.get(id) ?? id)}; \`rig revise ${rigArg} --deepen ${id}\` would research and plan it first`,
  );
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
    .option(
      "--node <id>",
      "write only this node (repeat to include more)",
      (node, nodes: string[] = []) => [...nodes, node],
    )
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
        ...nodeScope(options.node),
        ...(options.phase === undefined ? {} : { phase: options.phase }),
        limit: parseNumber(options.limit, "--limit", true),
      },
      options,
    ),
  );
}
