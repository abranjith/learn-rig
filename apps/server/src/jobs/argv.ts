import { type JobRequest, type NamesAgreement, planEditFlag } from "@learn-rig/contract";

export const ENCODED_REVISE_ARGV = "encoded-revise";

/** Builds tokens for the real Commander commands using an absolute path from the catalog. */
export function buildJobArgv(request: JobRequest, rigPath: string, jobId: string): string[] {
  const argv: string[] = [request.op, rigPath];
  const positionals: string[] = [];
  const option = (name: string, value: string | number | undefined) => {
    if (value !== undefined) argv.push(`--${name}=${value}`);
  };
  const boolean = (name: string, enabled: boolean | undefined) => {
    if (enabled) argv.push(`--${name}`);
  };
  const names = (args: NamesAgreement) => {
    option("share-names", args.shareNames);
    for (const id of args.keepPrivate ?? []) option("keep-private", id);
  };
  if (request.op === "build") {
    boolean("approve", request.args.approve);
    boolean("pause-after-part", request.args.pauseAfterPart);
    option("max-total-usd", request.args.maxTotalUsd);
    // The only flag a build takes: the learner's consent to a Git folder.
    boolean("git-init", request.flags?.gitInit);
    argv.push(`--job-id=${jobId}`);
    return argv;
  }
  switch (request.op) {
    case "author":
      option("level", request.args.level);
      option("phase", request.args.phase);
      option("node", request.args.node);
      for (const node of request.args.nodes ?? []) option("node", node);
      option("limit", request.args.limit);
      for (const track of request.args.tracks ?? []) option("track", track);
      boolean("bridges-only", request.args.bridgesOnly);
      boolean("regenerate", request.args.regenerate);
      break;
    case "assess":
      option("what", request.args.what);
      option("level", request.args.level);
      option("phase", request.args.phase);
      option("node", request.args.node);
      option("count", request.args.count);
      option("limit", request.args.limit);
      for (const track of request.args.tracks ?? []) option("track", track);
      break;
    case "quiz":
      option("node", request.args.node);
      option("level", request.args.level);
      option("count", request.args.count);
      break;
    case "refresh":
      option("node", request.args.node);
      option("track", request.args.track);
      option("limit", request.args.limit);
      boolean("check-only", request.args.checkOnly);
      boolean("include-unreadable", request.args.includeUnreadable);
      option("expect", request.args.expect);
      break;
    case "next":
      option("limit", request.args.limit);
      break;
    case "review":
      option("node", request.args.node);
      option("track", request.args.track);
      option("level", request.args.level);
      boolean("no-bridges", !request.args.bridges);
      break;
    case "revise":
      for (const track of request.args.deepen?.tracks ?? []) option("deepen", track);
      option("to", request.args.deepen?.to);
      boolean("no-research", request.args.noResearch);
      names(request.args);
      if (request.args.note !== undefined) positionals.push("--", request.args.note);
      break;
    case "bridge-add":
      argv.splice(0, 2, "bridge", "add", rigPath, request.args.bridge);
      option("label", request.args.label);
      option("familiar", request.args.familiar);
      break;
    case "plan-edit":
      argv.splice(0, 2, "plan", "edit", rigPath);
      for (const edit of request.args.edits) {
        const [name, value] = planEditFlag(edit);
        if (value === undefined) boolean(name, true);
        else option(name, value);
      }
      break;
    case "research":
      boolean("pending", request.args.pending);
      for (const track of request.args.tracks ?? []) option("track", track);
      names(request.args);
      break;
    case "revert":
      argv.splice(1, 1, request.args.job);
      option("rig", rigPath);
      break;
    case "approve":
      break;
  }
  option("model", request.flags?.model);
  option("max-budget-usd", request.flags?.maxBudgetUsd);
  option("concurrency", request.flags?.concurrency);
  if (request.flags?.gitInit !== undefined)
    argv.push(request.flags.gitInit ? "--git-init" : "--no-git-init");
  boolean("dry-run", request.flags?.dryRun);
  argv.push(...positionals, `--job-id=${jobId}`);
  return argv;
}

/** The server-made files of one grade job, all under `<home>/grading/<jobId>/`. */
export interface GradeJobFiles {
  readonly submission: string;
  readonly followUp?: string | undefined;
  readonly out: string;
}

/**
 * The `rig grade` tokens for an Arena round (FEAT-012). Answer text never reaches argv: it is in
 * the files. Only the validated scenario id, the content hash and server-made paths do.
 */
export function buildGradeArgv(input: {
  readonly rigPath: string;
  readonly scenario: string;
  readonly files: GradeJobFiles;
  readonly expectHash: string;
  readonly jobId: string;
}): string[] {
  return [
    "grade",
    input.rigPath,
    `--scenario=${input.scenario}`,
    `--submission=${input.files.submission}`,
    ...(input.files.followUp === undefined ? [] : [`--followup=${input.files.followUp}`]),
    `--expect-hash=${input.expectHash}`,
    `--out=${input.files.out}`,
    `--job-id=${input.jobId}`,
  ];
}

/**
 * The `rig new` tokens for a course created in the app (FEAT-029). The answers are in the private
 * file; only the checked id, checked flags and paths made by the server are here.
 */
export function buildNewArgv(input: {
  readonly id: string;
  readonly library: string;
  readonly answers: string;
  readonly gitInit: boolean;
  readonly model?: string | undefined;
  readonly maxTotalUsd?: number | undefined;
  readonly jobId: string;
}): string[] {
  return [
    "new",
    input.id,
    `--in=${input.library}`,
    `--answers=${input.answers}`,
    ...(input.gitInit ? ["--git-init"] : []),
    ...(input.model === undefined ? [] : [`--model=${input.model}`]),
    ...(input.maxTotalUsd === undefined ? [] : [`--max-total-usd=${input.maxTotalUsd}`]),
    `--job-id=${input.jobId}`,
  ];
}
