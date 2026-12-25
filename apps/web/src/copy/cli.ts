import { jobFlagsSchema, planEditFlag, planEditRequestSchema } from "@learn-rig/contract";
export const cli = {
  tools: "rig status, rig next",
  courseId: "On the command line this course is",
  grade: "rig grade --dry-run",
  init: "--git-init",
  serve: "rig serve",
  course: "rig",
  chapter: "track",
  topic: "node",
  lesson: "layer",
  depth: "level",
  challenge: "boss",
  explainWith: "bridge",
  task: "job",
  stage: "part",
  preview: "--dry-run",
  build: "rig build",
  plan: "rig plan",
  addSource: "rig sources add <name> --local <folder>",
  gitIdentity: [
    'git config --global user.name "Your Name"',
    'git config --global user.email "you@example.com"',
  ],
};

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
  } else if (op === "plan-edit") {
    const edits = planEditRequestSchema.safeParse({ edits: args.edits }).data?.edits;
    // Without an edit of the learner's, `rig research` made the change itself.
    if (edits === undefined) command.push("research", quote(rigId));
    else {
      command.push("plan", "edit", quote(rigId));
      for (const edit of edits) {
        const [name, value] = planEditFlag(edit);
        command.push(`--${name}`, ...(value === undefined ? [] : [quote(value)]));
      }
    }
  }
  // The folder may not exist yet, so the course is named by the id that was asked for.
  else if (op === "new") command.push("new", quote(String(args.id ?? rigId)));
  else command.push(quote(op), quote(rigId));
  function addOption(key: string, value: unknown) {
    if (typeof value === "string" || typeof value === "number")
      command.push(flag(key), quote(String(value)));
  }
  if (Object.hasOwn(valueOptions, op))
    for (const key of valueOptions[op] ?? []) addOption(key, args[key]);
  if (op === "new") {
    for (const site of Array.isArray(args.avoid) ? args.avoid : []) addOption("avoid", site);
    if (args.research === false) command.push("--no-research");
  }
  if (["author", "assess", "research"].includes(op) && Array.isArray(args.tracks)) {
    for (const track of args.tracks) addOption("track", track);
  }
  if (op === "author" || op === "refresh")
    for (const key of boolOptions[op]) if (args[key] === true) command.push(flag(key));
  if (op === "build") {
    for (const key of ["approve", "pauseAfterPart"])
      if (args[key] === true) command.push(flag(key));
    addOption("maxTotalUsd", args.maxTotalUsd);
  }
  if (op === "review" && args.bridges === false) command.push("--no-bridges");
  const flags = jobFlagsSchema.safeParse(args.flags).data;
  if (flags) {
    if (["next", "author", "assess", "quiz", "refresh", "revise", "new", "research"].includes(op)) {
      for (const key of ["model", "maxBudgetUsd", "concurrency"] as const)
        addOption(key, flags[key]);
    }
    if (flags.gitInit !== undefined) command.push(flags.gitInit ? "--git-init" : "--no-git-init");
    if (flags.dryRun) command.push("--dry-run");
  }
  if (op === "revise") {
    if (args.noResearch === true) command.push("--no-research");
    const note = String(args.note ?? "<note>");
    if (note.startsWith("-")) command.push("--");
    command.push(quote(note, true));
  }
  return command.join(" ");
}
