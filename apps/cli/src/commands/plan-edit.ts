import { contentIdSchema, type PlanEdit } from "@learn-rig/contract";
import { dryRunJob, type PlanEditReport, planEditOp, runJob } from "@learn-rig/runner";
import type { Command } from "commander";
import { UsageError } from "../errors.js";
import type { CliIo } from "../main.js";
import {
  addOpOptions,
  errorFor,
  type OpFlags,
  prepareOpRun,
  withCliErrors,
} from "../op-command.js";
import { plain } from "../plan-print.js";
import { answeredLines } from "../status-print.js";

/** One flag of `rig plan edit`: how it reads, and the edit its value stands for. */
interface EditFlag {
  readonly flag: string;
  /** Absent for a flag without a value. */
  readonly value?: string;
  readonly help: string;
  readonly edit: (value: string) => PlanEdit;
}

type RequestAnswer = Extract<PlanEdit, { type: "answer-request" }>["answer"];

/** `www.example.org`, `https://…` or `<topic>=https://…`, which names one topic's request. */
function requestFlag(answer: RequestAnswer, help: string): EditFlag {
  return {
    flag: `--${answer}-request`,
    value: "<site|page>",
    help,
    edit(text) {
      const at = text.indexOf("=");
      const node = text.slice(0, Math.max(at, 0)).trim();
      const named = contentIdSchema.safeParse(node).success && text.slice(at + 1).includes("://");
      const address = (named ? text.slice(at + 1) : text).trim();
      const target = address.includes("://")
        ? { type: "page" as const, url: address, ...(named ? { node } : {}) }
        : { type: "site" as const, host: address };
      return { type: "answer-request", target, answer };
    },
  };
}

const idsOf = (text: string) =>
  text
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");

/** Splits `<name>=<value>` at the first `=`, because an address may hold more of them. */
function pairOf(flag: string, form: string, text: string): [string, string] {
  const at = text.indexOf("=");
  if (at <= 0 || at === text.length - 1) {
    throw new UsageError(`${flag} expects ${form}; got "${plain(text)}"`);
  }
  return [text.slice(0, at).trim(), text.slice(at + 1).trim()];
}

function pairFlag(
  flag: string,
  value: string,
  help: string,
  edit: (name: string, value: string) => PlanEdit,
): EditFlag {
  return { flag, value, help, edit: (text) => edit(...pairOf(flag, value, text)) };
}

export const EDIT_FLAGS: readonly EditFlag[] = [
  {
    flag: "--remove-topic",
    value: "<topic>",
    help: "remove a topic and its sources",
    edit: (topic) => ({ type: "remove-topic", topic }),
  },
  {
    flag: "--remove-chapter",
    value: "<chapter>",
    help: "remove a chapter with all its topics",
    edit: (chapter) => ({ type: "remove-chapter", chapter }),
  },
  pairFlag(
    "--order-topics",
    "<chapter>=<topic,topic,…>",
    "put a chapter's topics in this order; name each one",
    (chapter, topics) => ({ type: "order-topics", chapter, topics: idsOf(topics) }),
  ),
  {
    flag: "--order-chapters",
    value: "<chapter,chapter,…>",
    help: "put the chapters in this order; name each one",
    edit: (chapters) => ({ type: "order-chapters", chapters: idsOf(chapters) }),
  },
  pairFlag(
    "--drop-depth",
    "<chapter>=<level>",
    "leave a depth such as L2, and every deeper one, out of a chapter",
    (chapter, level) => ({ type: "drop-depth", chapter, level }),
  ),
  {
    flag: "--order-parts",
    value: "<part,part,…>",
    help: "build the parts in this order; name each one",
    edit: (parts) => ({ type: "order-parts", parts: idsOf(parts) }),
  },
  {
    flag: "--remove-part",
    value: "<part>",
    help: "leave a part out of the build order",
    edit: (part) => ({ type: "remove-part", part }),
  },
  {
    flag: "--block-site",
    value: "<site>",
    help: "never read a site or the sites below it, and remove its pages from the plan",
    edit: (site) => ({ type: "block-site", site }),
  },
  {
    flag: "--allow-site",
    value: "<site>",
    help: "let lessons read a site and the sites below it",
    edit: (site) => ({ type: "allow-site", site }),
  },
  pairFlag(
    "--add-page",
    "<topic>=<address>",
    "add a web page to a topic's sources",
    (topic, url) => ({ type: "add-page", topic, url }),
  ),
  pairFlag(
    "--remove-page",
    "<topic>=<address>",
    "remove a web page from a topic's sources",
    (topic, url) => ({ type: "remove-page", topic, url }),
  ),
  {
    flag: "--discard-changes",
    help: "drop the changes that wait for approval",
    edit: () => ({ type: "discard-update" }),
  },
  {
    flag: "--remove-new",
    value: "<id>",
    help: "take a new topic or chapter out of the changes that wait for approval",
    edit: (id) => ({ type: "remove-new", id }),
  },
  requestFlag("allow", "let lessons read a site, or add a page, that a lesson asked for"),
  requestFlag("refuse", "turn down a site or page a lesson asked for, and block the site"),
  requestFlag("dismiss", "keep the lessons that asked for a site or page as they are"),
];

const usageOf = ({ flag, value }: EditFlag) => (value === undefined ? flag : `${flag} ${value}`);

function noEdits(rigArg: string): UsageError {
  const width = Math.max(...EDIT_FLAGS.map((flag) => usageOf(flag).length));
  return new UsageError(
    [
      "say what to change with one or more of these:",
      ...EDIT_FLAGS.map((flag) => `  ${usageOf(flag).padEnd(width)}  ${flag.help}`),
      `To see the plan and its ids, run rig plan ${rigArg}`,
    ].join("\n"),
  );
}

const opensPage = (edit: PlanEdit) =>
  edit.type === "add-page" ||
  (edit.type === "answer-request" && edit.answer === "allow" && edit.target.type === "page");

/** One line per change, then the warnings. */
function noteLines({ notes }: PlanEditReport): string[] {
  return [
    ...notes
      .filter(({ kind }) => kind === "change")
      .map(({ code, message }) =>
        code === "plan.update.discarded"
          ? "the waiting changes were dropped; the rig is as it was"
          : plain(message),
      ),
    ...notes
      .filter(({ kind }) => kind === "warning")
      .map(({ code, message }) =>
        code === "plan.unchanged" ? plain(message) : `Warning: ${plain(message)}`,
      ),
  ];
}

async function planEdit(
  rigArg: string,
  edits: readonly PlanEdit[],
  flags: OpFlags,
  io: CliIo,
): Promise<void> {
  if (edits.length === 0) {
    throw noEdits(rigArg);
  }
  const run = await prepareOpRun(io, { agent: false }, rigArg, flags);
  if (run === undefined) {
    return;
  }
  const { rigDir, options, json } = run;
  // The changes are the output; the steps of the job would only repeat them.
  const { onEvent: _onEvent, onPlan: _onPlan, ...env } = run.env;
  const say = (lines: readonly string[]) => io.stdout.write(`${lines.join("\n")}\n`);
  const args = { edits };
  if (flags.dryRun === true) {
    const result = await dryRunJob(planEditOp, rigDir, args, options, env);
    if (json) {
      io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    }
    if (result.exitCode !== 0) {
      throw errorFor(result.exitCode, result.problems.join("\n"));
    }
    if (!json) {
      say([
        ...noteLines(result.planReport as PlanEditReport),
        ...(edits.some(opensPage)
          ? ["Pages are not opened in a dry run, so a page to add may still be refused."]
          : []),
        "This was a dry run: nothing was changed.",
      ]);
    }
    return;
  }
  const result = await withCliErrors(() => runJob(planEditOp, rigDir, args, options, env));
  const report = result.planReport as PlanEditReport;
  if (json) {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.exitCode === 0) {
    say([
      ...noteLines(report),
      ...answeredLines(report.answered ?? [], rigArg),
      result.commits === 0 ? "Nothing was changed." : `Undo with \`rig revert ${result.jobId}\``,
    ]);
  }
  if (result.exitCode !== 0) {
    const problems = (report.problems ?? []).map(({ message }) => plain(message));
    const reason = result.stop?.message ?? result.tasks[0]?.error?.message;
    throw errorFor(
      result.exitCode,
      [
        ...(problems.length > 0 ? problems : [reason ?? "the change was not saved"]),
        "Nothing was changed.",
      ].join("\n"),
    );
  }
}

/** `rig plan edit <rig> <edits…>`: changes the plan without an agent, all edits or none. */
export function registerPlanEdit(plan: Command, io: CliIo): void {
  // One list for every flag: the order on the command line is the order of the edits.
  const edits: PlanEdit[] = [];
  const command = plan
    .command("edit")
    .description(
      "change a course's plan without an agent: all changes are saved together, in this order, or none is",
    )
    .argument("<rig>", "rig id or folder (use the folder for a course whose id is `edit`)");
  for (const entry of EDIT_FLAGS) {
    const { value, help, edit } = entry;
    const add = (text: string) => {
      edits.push(edit(text));
      return edits;
    };
    if (value === undefined) {
      command.option(usageOf(entry), help);
      command.on(`option:${entry.flag.slice(2)}`, () => add(""));
    } else {
      command.option(usageOf(entry), `${help} (repeatable)`, add);
    }
  }
  addOpOptions(command, { agent: false, shell: io.env.LEARN_RIG_SHELL_JOB === "1" }).action(
    (rigArg: string, flags: OpFlags) => planEdit(rigArg, edits, flags, io),
  );
}
