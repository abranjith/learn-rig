import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { humanIdSchema, RIG_MANIFEST_FILE } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import {
  checkStartPages,
  cleanupRigFolder,
  type GitConsent,
  type JobResult,
  newOp,
  noConsentMessage,
  type PreparedRigFolder,
  planRigFolder,
  prepareRigFolder,
  type RigFolderPlan,
} from "@learn-rig/runner";
import {
  discoverRigs,
  gitInitSetting,
  readConfig,
  resolveLibrary,
  updateConfig,
} from "@learn-rig/store";
import type { Command } from "commander";
import { levelsLine, loadRigAt } from "../course-text.js";
import { formatOutline, formatProposals } from "../curriculum-print.js";
import { PreconditionError, UsageError } from "../errors.js";
import { askGitConsent, resolveGitInit } from "../git-consent.js";
import { homeFor } from "../home.js";
import {
  confirmAdditions,
  describeAdditions,
  type InterviewFlags,
  type InterviewResult,
  runInterview,
  type SourceAddition,
} from "../interview.js";
import { type CliIo, readCliVersion } from "../main.js";
import { laterSteps, runResearchedNew } from "../new-researched.js";
import {
  addOpOptions,
  canPrompt,
  errorFor,
  gitEnvOf,
  type OpFlags,
  runOpCommand,
} from "../op-command.js";
import type { Prompter } from "../prompts.js";
import { collect } from "../source-entry.js";

/** The flags of `rig new`. */
export interface NewFlags
  extends OpFlags,
    Omit<InterviewFlags, "web" | "local" | "mcp" | "url" | "avoid"> {
  readonly in?: string;
  readonly web: string[];
  readonly local: string[];
  readonly mcp: string[];
  readonly url: string[];
  readonly avoid: string[];
}

/** Stops on the folder plan's problems: exit 2 when any is a usage problem, else 3. */
function refuse(plan: RigFolderPlan): void {
  if (plan.problems.length === 0) {
    return;
  }
  const code = plan.problems.some((problem) => problem.exitCode === 2) ? 2 : 3;
  throw errorFor(code, plan.problems.map((problem) => problem.message).join("\n"));
}

/** How the next-step commands name the rig: its id in the library, else its folder. */
function rigRef(dir: string, libraryDir: string, id: string): string {
  if (resolve(dir) === resolve(libraryDir, id)) {
    return id;
  }
  return /\s/.test(dir) ? JSON.stringify(dir) : dir;
}

/** What `rig new` prints after the Designer's commit. */
export async function createdSummary(
  dir: string,
  ref: string,
  result: JobResult,
): Promise<string | undefined> {
  const rig = await loadRigAt(dir);
  if (rig?.curriculum === undefined) {
    return undefined;
  }
  const commit = result.tasks.find((task) => task.commit !== undefined)?.commit;
  const notes = result.tasks.flatMap((task) => task.notes ?? []);
  return [
    `Created the rig at ${dir}${commit === undefined ? "" : ` (commit ${commit.slice(0, 12)})`}`,
    "",
    formatOutline(rig.curriculum, "Proposed topic list"),
    levelsLine(rig.manifest),
    `Mentor: ${rig.manifest.mentor.name}: ${rig.manifest.mentor.voice}`,
    formatProposals(rig.proposals),
    notes.length === 0
      ? ""
      : ["Notes from the Designer:", ...notes.map((note) => `  ${note}`)].join("\n"),
    "",
    `Next: read ${join(dir, "curriculum.yaml")}, then ask for changes with \`rig revise ${ref} "<note>"\` or approve it with \`rig approve ${ref}\`.`,
  ]
    .filter((part, index, parts) => part !== "" || parts[index - 1] !== "")
    .join("\n")
    .trimEnd();
}

/** The interview answers, for the dry run. */
function describeInterview(interview: InterviewResult): string[] {
  const { args } = interview;
  const lines = [`topic: ${args.topic}`];
  for (const key of ["goal", "prior", "time", "license"] as const) {
    const value = args[key];
    if (value !== undefined) {
      lines.push(`${key}: ${value}`);
    }
  }
  if (args.compare !== undefined) {
    lines.push(`compare with: ${args.compare.familiar}`);
  }
  const sources = args.sources;
  if (sources !== undefined && args.research === true) {
    lines.push(
      `sites to look at first: ${(sources.web?.domains ?? []).join(", ") || "none"}`,
      `sites to avoid: ${(args.avoid ?? []).join(", ") || "none"}`,
      `your own notes: ${[...(sources.local ?? []), ...(sources.mcp ?? [])].join(", ") || "none"}`,
    );
  } else if (sources !== undefined) {
    lines.push(
      `sources: local [${(sources.local ?? []).join(", ")}], mcp [${(sources.mcp ?? []).join(", ")}], web [${(sources.web?.domains ?? []).join(", ")}], search ${sources.web?.search === true ? "allowed" : "off"}`,
    );
  }
  for (const page of args.startPages ?? []) {
    lines.push(`start page: ${page}`);
  }
  return lines.map((line) => `  ${line}`);
}

/**
 * Checks the starting pages with the runner's own web reader (FEAT-005 TASK-008), so a page it
 * could never read again is caught before a job is paid for. An unreadable page is exit 2
 * without a terminal; at one, the user may drop it. Returns the interview without the dropped
 * pages (and without a domain only a dropped page brought in).
 */
async function checkPages(
  io: CliIo,
  interview: InterviewResult,
  prompter: Prompter | undefined,
  write: (line: string) => void,
): Promise<InterviewResult> {
  const pages = interview.args.startPages ?? [];
  if (pages.length === 0) {
    return interview;
  }
  const domains = interview.args.sources?.web?.domains ?? [];
  const policy = {
    mcp: [],
    local: [],
    web: { domains: [...domains], search: false },
  };
  const checks = await checkStartPages(pages, policy, {
    blocked: interview.args.avoid ?? [],
    userAgent: `learn-rig/${readCliVersion()}`,
    ...(io.services?.fetch === undefined ? {} : { fetch: io.services.fetch }),
  });
  write("Starting pages:");
  for (const check of checks) {
    write(`  ${check.url}: ${check.ok ? "readable" : (check.problem?.message ?? "unreadable")}`);
  }
  const bad = checks.filter((check) => !check.ok);
  if (bad.length === 0) {
    return interview;
  }
  const listing = bad.map((check) => `  ${check.url}: ${check.problem?.message ?? "unreadable"}`);
  if (prompter === undefined) {
    throw new UsageError(
      [
        "these starting pages can't be read, so the rig was not created:",
        ...listing,
        "remove them, or give pages that are plain HTML or text",
      ].join("\n"),
    );
  }
  for (const check of bad) {
    if (!(await prompter.confirm(`Drop ${check.url} and continue?`, { default: true }))) {
      throw new UsageError(`the starting page ${check.url} can't be read; the rig was not created`);
    }
  }
  const kept = pages.filter((page) => !bad.some((check) => check.url === page));
  const keptHosts = new Set(kept.map((page) => new URL(page).hostname));
  const dropped = interview.pageDomains.filter((domain) => !keptHosts.has(domain));
  const { startPages: _, ...rest } = interview.args;
  return {
    ...interview,
    args: {
      ...rest,
      ...(kept.length === 0 ? {} : { startPages: kept }),
      sources: {
        ...interview.args.sources,
        web: {
          ...interview.args.sources?.web,
          domains: domains.filter((domain) => !dropped.includes(domain)),
        },
      },
    },
    pageDomains: interview.pageDomains.filter((domain) => !dropped.includes(domain)),
  };
}

/** Writes the confirmed registry additions (the last step before anything is created). */
async function saveAdditions(home: string, additions: readonly SourceAddition[]): Promise<void> {
  if (additions.length === 0) {
    return;
  }
  await updateConfig(home, (config) => {
    const sources = { ...config.sources };
    for (const { id, entry } of additions) {
      if (!Object.hasOwn(sources, id)) {
        sources[id] = entry;
      }
    }
    return { ...config, sources };
  });
}

/**
 * `rig new <id>`: the interview, then the Designer (FEAT-005 TASK-006). Every check that can
 * refuse runs before the first question, and nothing is saved or created until every answer
 * is in and confirmed.
 */
export function registerNew(program: Command, io: CliIo): void {
  const cmd = program
    .command("new")
    .description("design a new rig: a short interview, then a proposed profile and topic list")
    .argument("<id>", "the rig's id and folder name (lowercase words joined by hyphens)")
    .option("--in <dir>", "create the rig in this folder instead of the library")
    .option("--topic <text>", "what to learn")
    .option("--goal <text>", "what the learner wants to be able to do")
    .option("--prior <text>", "what the learner already knows")
    .option("--time <text>", "how much time the learner has")
    .option(
      "--compare <familiar>",
      "something the learner already knows, to compare new ideas with",
    )
    .option("--license <id>", "the content license (default CC-BY-4.0)")
    .option(
      "--web <domain>",
      "a site you trust: research looks there first, and lessons may read it (repeatable)",
      collect,
      [],
    )
    .option("--avoid <domain>", "a site research must not use (repeatable)", collect, [])
    .option("--no-research", "write the outline without searching the web for how to teach it")
    .option("--search", "with --no-research: allow web search to find pages")
    .option("--no-search", "with --no-research: do not allow web search (the default)")
    .option(
      "--local <id=dir>",
      "a folder of your notes, registered under the id if it is new (repeatable)",
      collect,
      [],
    )
    .option("--mcp <id>", "a registered MCP source the rig may use (repeatable)", collect, [])
    .option("--url <https-url>", "a page to start reading from (repeatable)", collect, [])
    .option("--yes", "add new sources to your registry without asking");
  addOpOptions(cmd, { agent: true }).action(async (id: string, flags: NewFlags) => {
    if (!humanIdSchema.safeParse(id).success) {
      throw new UsageError(
        `"${id}" is not a valid rig id: use lowercase letters and digits joined by single hyphens`,
      );
    }
    const ctx = await homeFor(io);
    const config = await readConfig(ctx.home.path);
    const prompter = canPrompt(io, flags) ? io.prompter : undefined;
    const gitEnv = gitEnvOf(io.env);
    const write = (line: string) => {
      if (flags.json !== true) {
        io.stdout.write(`${line}\n`);
      }
    };

    // 1. The target folder.
    const library = resolveLibrary({
      ...(flags.in === undefined ? {} : { inFlag: resolve(io.cwd, flags.in) }),
      env: io.env,
      ...(config.library === undefined ? {} : { setting: config.library }),
      home: ctx.home.path,
      platform: ctx.platform,
    });
    const dir = join(library.path, id);
    const known = (await discoverRigs(ctx, config)).rigs.filter(
      (rig) => rig.manifest?.id === id && resolve(rig.path) !== resolve(dir),
    );
    for (const other of known) {
      io.stderr.write(
        `warning: another rig with the id ${id} is at ${other.path}; commands will need a path to tell them apart\n`,
      );
    }

    // 2. Folder and git checks, before the first question.
    let consent: GitConsent = resolveGitInit(
      flags.gitInit,
      gitInitSetting(config),
      prompter !== undefined,
    );
    let plan = await planRigFolder(dir, {
      gitInit: consent,
      env: gitEnv,
      flagGiven: flags.gitInit === true,
    });
    refuse(plan);

    // 3. The git question, only when the user has not decided.
    if (plan.needsConsent) {
      if (prompter === undefined || !(await askGitConsent(prompter, dir))) {
        throw new PreconditionError(noConsentMessage(dir));
      }
      consent = "yes";
      plan = await planRigFolder(dir, { gitInit: consent, env: gitEnv, flagGiven: true });
      refuse(plan);
    }

    // 4. The interview, then the starting-page check (it only reads, so a dry run runs it too).
    const answers = await runInterview({
      id,
      flags,
      ...(prompter === undefined ? {} : { prompter }),
      registry: config.sources,
      cwd: io.cwd,
      say: write,
    });
    if (answers.pageDomains.length > 0) {
      write(
        `Web domains added for your starting pages: ${answers.pageDomains.join(", ")} (the rig may read any page on them)`,
      );
    }
    if (answers.args.research === true && flags.search !== undefined) {
      write(
        "--search and --no-search change nothing here: research always searches the web, and lessons never do. They work with --no-research.",
      );
    }
    const interview = await checkPages(io, answers, prompter, write);
    const args = { ...interview.args, dir };
    const gitConsent: GitConsent = plan.gitInit ? "yes" : consent === "ask" ? "no" : consent;

    if (flags.dryRun === true) {
      write(`would create the rig ${id} with:`);
      for (const line of describeInterview(interview)) {
        write(line);
      }
      if (interview.additions.length > 0) {
        write("would add these sources to your source registry:");
        for (const line of describeAdditions(interview.additions)) {
          write(line);
        }
      }
      const extraSources: SourceRegistry = Object.fromEntries(
        interview.additions.map(({ id: sourceId, entry }) => [sourceId, entry]),
      );
      const { local = [], mcp = [] } = args.sources ?? {};
      await runOpCommand(io, newOp, async () => dir, args, flags, {
        gitConsent,
        extraSources,
        ...(args.research === true
          ? { afterDryRun: async () => laterSteps(local.length + mcp.length > 0) }
          : {}),
      });
      return;
    }

    // 5. Registry additions: confirmed, then written last before anything is created.
    await confirmAdditions(
      interview.additions,
      {
        ...(flags.yes === undefined ? {} : { yes: flags.yes }),
        ...(prompter === undefined ? {} : { prompter }),
      },
      write,
    );
    await saveAdditions(ctx.home.path, interview.additions);

    // 6. The folder, the job, and the cleanup when nothing was committed.
    const prepared: PreparedRigFolder = await prepareRigFolder(plan, { env: gitEnv });
    const ref = rigRef(dir, ctx.library.path, id);
    try {
      if (args.research === true) {
        await runResearchedNew({ io, dir, ref, args, flags, gitConsent });
      } else {
        await runOpCommand(io, newOp, async () => dir, args, flags, {
          gitConsent,
          afterSuccess: (rigDir, result) => createdSummary(rigDir, ref, result),
        });
      }
    } catch (cause) {
      const committed = existsSync(join(dir, RIG_MANIFEST_FILE));
      for (const warning of await cleanupRigFolder(prepared, { committed })) {
        io.stderr.write(`warning: ${warning}\n`);
      }
      if (!committed && interview.additions.length > 0) {
        io.stderr.write(
          `the sources you confirmed (${interview.additions.map((a) => a.id).join(", ")}) stay in your source registry\n`,
        );
      }
      throw cause;
    }
  });
}
