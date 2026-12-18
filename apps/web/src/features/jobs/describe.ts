import { jobFlagsSchema } from "@learn-rig/contract";

const labels: Readonly<Record<string, string>> = {
  next: "Generate next phase",
  author: "Go deeper",
  assess: "Add practice",
  refresh: "Refresh",
  "bridge-add": "Add bridge",
  review: "Mark reviewed",
  approve: "Approve",
  revise: "Revise",
  quiz: "Generate questions",
  revert: "Revert",
  new: "Create rig",
  grade: "Grade answer",
};
const outcomes: Readonly<Record<number, string>> = {
  0: "The operation completed.",
  1: "The operation failed.",
  2: "The operation received invalid input.",
  3: "A prerequisite is missing, such as a Git repository, source, or agent, or the rig is locked.",
};

export function opLabel(op: string) {
  return Object.hasOwn(labels, op) ? (labels[op] ?? op) : op;
}

export function exitMeaning(code: number | null) {
  return code === null
    ? "The job did not complete."
    : (outcomes[code] ?? "The job did not complete.");
}

const valueOptions: Readonly<Record<string, readonly string[]>> = {
  next: ["limit"],
  author: ["level", "phase", "node", "limit"],
  assess: ["what", "level", "phase", "node", "count", "limit"],
  refresh: ["node", "track", "limit"],
  review: ["node", "track", "level"],
  quiz: ["node", "level", "count"],
  "bridge-add": ["label", "familiar"],
  new: ["topic", "goal", "prior", "time", "license", "compare"],
};

const boolOptions = {
  author: ["bridgesOnly", "regenerate"],
  refresh: ["checkOnly", "includeUnreadable"],
} as const;

/** Format an equivalent command for display in a POSIX shell. */
function quote(value: string, force = false): string {
  if (!force && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(value)) return value;
  return `"${value.replace(/["\\$`]/g, "\\$&")}"`;
}

function flag(key: string): string {
  return `--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

export function cliCommand(rigId: string, op: string, args: Record<string, unknown>): string {
  const command = ["rig"];
  if (op === "bridge-add")
    command.push("bridge", "add", quote(rigId), quote(String(args.bridge ?? "")));
  else if (op === "revert") command.push("revert", quote(String(args.job ?? "")));
  else if (op === "grade") {
    // The answer files are private to the server; the command shows their shape only.
    return [
      "rig",
      "grade",
      quote(rigId),
      "--scenario",
      quote(String(args.scenario ?? "<scenario>")),
      "--submission",
      "<file>",
    ].join(" ");
  } else command.push(quote(op), quote(rigId));
  function addOption(key: string, value: unknown) {
    if (typeof value === "string" || typeof value === "number")
      command.push(flag(key), quote(String(value)));
  }
  if (Object.hasOwn(valueOptions, op))
    for (const key of valueOptions[op] ?? []) addOption(key, args[key]);
  if ((op === "author" || op === "assess") && Array.isArray(args.tracks)) {
    for (const track of args.tracks) addOption("track", track);
  }
  if (op === "author" || op === "refresh")
    for (const key of boolOptions[op]) if (args[key] === true) command.push(flag(key));
  if (op === "review" && args.bridges === false) command.push("--no-bridges");
  const flags = jobFlagsSchema.safeParse(args.flags).data;
  if (flags) {
    if (["next", "author", "assess", "quiz", "refresh", "revise", "new"].includes(op)) {
      for (const key of ["model", "maxBudgetUsd", "concurrency"] as const)
        addOption(key, flags[key]);
    }
    if (flags.gitInit !== undefined) command.push(flags.gitInit ? "--git-init" : "--no-git-init");
    if (flags.dryRun) command.push("--dry-run");
  }
  if (op === "revise") {
    const note = String(args.note ?? "");
    if (note.startsWith("-")) command.push("--");
    command.push(quote(note, true));
  }
  return command.join(" ");
}
