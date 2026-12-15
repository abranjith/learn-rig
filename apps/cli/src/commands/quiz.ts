import { quizOp } from "@learn-rig/runner";
import type { Command } from "commander";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, parseNumber, runOpCommand } from "../op-command.js";

interface QuizOptions extends OpFlags {
  readonly node: string;
  readonly level: string;
  readonly count?: string;
}

export function registerQuiz(program: Command, io: CliIo): void {
  const command = program
    .command("quiz")
    .description("add follow-up questions for one layer")
    .argument("<rig>", "rig id or folder")
    .requiredOption("--node <id>", "node to quiz")
    .requiredOption("--level <L>", "depth level")
    .option("--count <n>", "questions to add, 1–6 (default 2)");
  addOpOptions(command, { agent: true }).action((rig: string, options: QuizOptions) =>
    runOpCommand(
      io,
      quizOp,
      rig,
      {
        node: options.node,
        level: options.level,
        count: parseNumber(options.count, "--count", true),
      },
      options,
      {
        async afterSuccess(_dir, result) {
          return result.tasks.flatMap((task) => task.notes?.slice(1) ?? []).join("\n") || undefined;
        },
      },
    ),
  );
}
