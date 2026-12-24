import {
  hasPrivateSources,
  type NamesAgreement,
  type OpenWebName,
  type OpenWebScope,
  openWebNames,
  openWebNamesDigest,
  type Rig,
  sharedNames,
} from "@learn-rig/contract";
import { openWebProblems } from "@learn-rig/runner";
import type { Command } from "commander";
import { UsageError } from "./errors.js";
import type { CliIo } from "./main.js";
import { errorFor } from "./op-command.js";
import { plain } from "./plan-print.js";

/**
 * The learner's agreement to the names a web search may use, in a course with sources of their
 * own (FEAT-030 section 2.4). Asked in a terminal, else given with `--share-names`.
 */

export interface NameFlags {
  readonly shareNames?: string;
  readonly keepPrivate?: string[];
}

export interface NamesQuestion {
  readonly io: CliIo;
  readonly rig: Rig;
  readonly scope: OpenWebScope;
  readonly flags: NameFlags;
  readonly interactive: boolean;
  /** The same command, with these flags added. */
  readonly command: (flags: string) => string;
}

/** The flags that answer the question ahead of time. */
export function addNameOptions(command: Command): Command {
  return command
    .option(
      "--share-names <digest>",
      "agree to the names a web search may use, in a rig with your own notes or tools",
    )
    .option(
      "--keep-private <id>",
      "keep the name of a course, chapter, topic or depth out of web searches (repeatable)",
      (value: string, previous: string[] = []) => [...previous, value],
    );
}

const KINDS = { course: "course", chapter: "chapter", topic: "topic", depth: "depth" } as const;

const line = ({ kind, id, name }: OpenWebName) => `${plain(name)}   (${KINDS[kind]}, ${id})`;

const INTRO = [
  "This rig uses your own notes or tools, so its names may have come from them.",
  "Web research needs names to search for. The names you share may appear in web searches.",
];

/** The names of a run, and which of them the flags keep private. */
export function nameLines(rig: Rig, scope: OpenWebScope, flags: NameFlags): string[] {
  const names = openWebNames(rig, scope);
  const shared = new Set(sharedNames(names, flags.keepPrivate));
  return [
    ...INTRO,
    "Names:",
    ...names.map((name) => `  ${line(name)}${shared.has(name) ? "" : ", kept private"}`),
  ];
}

function checkKept(names: readonly OpenWebName[], keepPrivate: readonly string[]): void {
  const known = new Set(names.map(({ id }) => id));
  const unknown = keepPrivate.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    // A name kept private by mistake would be shared, so a typing error must stop the run.
    throw new UsageError(
      `there is no name to keep private with the id ${unknown.map((id) => `"${plain(id)}"`).join(", ")}; the ids are ${[...known].join(", ")}`,
    );
  }
}

/** Settles which names a search may use. Throws, with the way to go on, when it can't. */
export async function settleNames(question: NamesQuestion): Promise<NamesAgreement> {
  const { io, rig, scope, flags, interactive, command } = question;
  if (!hasPrivateSources(rig)) return {};
  const names = openWebNames(rig, scope);
  const keepPrivate = [...new Set(flags.keepPrivate ?? [])];
  checkKept(names, keepPrivate);
  const agreement = async (kept: readonly string[]): Promise<NamesAgreement> => ({
    shareNames: await openWebNamesDigest(sharedNames(names, kept)),
    ...(kept.length === 0 ? {} : { keepPrivate: [...kept] }),
  });
  if (flags.shareNames === undefined && interactive && io.prompter !== undefined) {
    io.stdout.write(`${INTRO.join("\n")}\n`);
    const shared = new Set(sharedNames(names, keepPrivate));
    const ticked = new Set(
      await io.prompter.checkbox(
        "Names to share for this search",
        names.map((name, index) => ({
          name: line(name),
          value: String(index),
          checked: shared.has(name),
        })),
      ),
    );
    const kept = names.filter((_, index) => !ticked.has(String(index))).map(({ id }) => id);
    return agreement([...new Set(kept)]);
  }
  const given: NamesAgreement = {
    ...(flags.shareNames === undefined ? {} : { shareNames: flags.shareNames }),
    ...(keepPrivate.length === 0 ? {} : { keepPrivate }),
  };
  const [problem] = await openWebProblems(rig, scope, given);
  if (problem === undefined) return given;
  const { shareNames } = await agreement(keepPrivate);
  throw errorFor(
    problem.exitCode,
    flags.shareNames !== undefined
      ? problem.message
      : [
          problem.message,
          ...nameLines(rig, scope, flags),
          `To share them, run ${command(
            [
              `--share-names ${shareNames}`,
              ...keepPrivate.map((id) => `--keep-private ${id}`),
            ].join(" "),
          )}`,
          "To keep a name private, add --keep-private <id> and leave out --share-names.",
        ].join("\n"),
  );
}
