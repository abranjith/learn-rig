import {
  contentIdSchema,
  DEFAULT_RIG_LICENSE,
  hostAllowed,
  hostnameSchema,
  type InterviewSources,
  type NewArgsInput,
  startPageProblem,
  withoutFragment,
} from "@learn-rig/contract";
import {
  redactRegistryEntry,
  type SourceRegistry,
  type SourceRegistryEntry,
} from "@learn-rig/contract/node";
import { missingSourceMessage } from "@learn-rig/runner";
import { PreconditionError, UsageError, withProblem } from "./errors.js";
import type { Prompter } from "./prompts.js";
import { buildEntry, checkedEntry, describeEntry, localRoot } from "./source-entry.js";

/**
 * The `rig new` interview (FEAT-005 TASK-006): every answer comes from a flag or, at a terminal,
 * a prompt. New sources are collected as additions to the user's registry; they are written
 * only after the user confirms and every other check has passed.
 */

/** The interview flags of `rig new`, as commander parses them. */
export interface InterviewFlags {
  readonly topic?: string;
  readonly goal?: string;
  readonly prior?: string;
  readonly time?: string;
  readonly compare?: string;
  readonly license?: string;
  readonly web: readonly string[];
  /** `--search` (true) or `--no-search` (false); undefined when neither was given. */
  readonly search?: boolean;
  /** `<id>=<dir>` pairs. */
  readonly local: readonly string[];
  readonly mcp: readonly string[];
  readonly url: readonly string[];
  readonly yes?: boolean;
  /** Research the outline on the web (`rig new` without `--no-research`). */
  readonly research?: boolean;
  readonly avoid?: readonly string[];
}

/** A source the interview adds to the user's registry. */
export interface SourceAddition {
  readonly id: string;
  readonly entry: SourceRegistryEntry;
}

export interface InterviewResult {
  /** The op args, without `dir` (the command adds it). */
  readonly args: Omit<NewArgsInput, "dir">;
  readonly additions: readonly SourceAddition[];
  /** Web domains added because a starting page is on them (typing the URL is consent). */
  readonly pageDomains: readonly string[];
}

export interface InterviewInput {
  readonly id: string;
  readonly flags: InterviewFlags;
  /** Ids of registered sources of any type, as the app's form gives them. */
  readonly registered?: readonly string[];
  /** Present only when the command may ask questions. */
  readonly prompter?: Prompter;
  readonly registry: SourceRegistry;
  readonly cwd: string;
  readonly now?: () => Date;
  /** Prints a line between the questions. */
  readonly say?: (line: string) => void;
}

/** Said before the first question whose answer a search may repeat. */
export const ANSWERS_NOTICE = "Your answers may appear in web searches.";

/** An empty answer is no answer. */
function answer(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

function checkId(id: string, what: string): string {
  if (!contentIdSchema.safeParse(id).success) {
    throw new UsageError(
      `"${id}" is not a valid ${what} id: use lowercase letters and digits joined by single hyphens`,
    );
  }
  return id;
}

function checkDomain(domain: string, flag = "--web"): string {
  const value = domain.trim().toLowerCase();
  if (!hostnameSchema.safeParse(value).success) {
    throw new UsageError(
      `${flag}: "${domain}" is not a domain; give a bare hostname such as docs.example.com`,
    );
  }
  return value;
}

/**
 * A starting page as `--url` or the prompt gave it: the fragment removed, and it must be a
 * plain `https:` URL (exit 2 otherwise).
 */
export function normalizeStartPage(value: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new UsageError(`--url: "${value}" is not a URL; give a full https:// address`);
  }
  if (url.protocol !== "https:") {
    throw new UsageError(`--url: ${url.href} is not https; only https pages can be read`);
  }
  const page = withoutFragment(url.href);
  const problem = startPageProblem(page);
  if (problem !== undefined) {
    throw new UsageError(`--url: ${page}: ${problem}`);
  }
  return page;
}

/** Splits a comma- or space-separated answer. */
function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/** Collects sources and the registry additions they need. */
class Sources {
  readonly local = new Set<string>();
  readonly mcp = new Set<string>();
  readonly domains = new Set<string>();
  readonly avoid = new Set<string>();
  readonly pages: string[] = [];
  /** Domains that only a starting page brought in. */
  readonly pageDomains: string[] = [];
  search = false;
  readonly additions = new Map<string, SourceRegistryEntry>();
  readonly #registry: SourceRegistry;
  readonly #cwd: string;
  readonly #now: () => Date;

  constructor(registry: SourceRegistry, cwd: string, now: () => Date) {
    this.#registry = registry;
    this.#cwd = cwd;
    this.#now = now;
  }

  #existing(id: string): SourceRegistryEntry | undefined {
    return Object.hasOwn(this.#registry, id) ? this.#registry[id] : undefined;
  }

  /** `--local <id>=<dir>`: reuses a registered folder, else adds it. */
  async addLocal(id: string, dir: string): Promise<void> {
    checkId(id, "source");
    const root = await localRoot(dir, this.#cwd);
    const existing = this.#existing(id);
    if (existing !== undefined) {
      if (existing.type !== "local") {
        throw new UsageError(
          `the source "${id}" is already registered as an ${existing.type} source`,
        );
      }
      if (existing.root !== root) {
        throw new UsageError(
          `the source "${id}" is already registered for ${existing.root}, not ${root}; pick another id`,
        );
      }
    } else {
      const added = this.additions.get(id);
      if (added !== undefined && (added.type !== "local" || added.root !== root)) {
        throw new UsageError(`the source "${id}" is given twice with different folders`);
      }
      this.additions.set(
        id,
        checkedEntry(id, { type: "local", root, addedAt: this.#now().toISOString() }),
      );
    }
    this.local.add(id);
  }

  /** `--mcp <id>`: must already be registered (exit 3 otherwise). */
  addMcp(id: string): void {
    checkId(id, "source");
    const existing = this.#existing(id) ?? this.additions.get(id);
    if (existing === undefined) {
      throw new PreconditionError(missingSourceMessage(id, "mcp"));
    }
    if (existing.type !== "mcp") {
      throw new UsageError(`the source "${id}" is a ${existing.type} source, not an MCP server`);
    }
    this.mcp.add(id);
  }

  /** A source that is registered already, by id alone; its type says where it goes. */
  addRegistered(id: string): void {
    const type = this.#existing(id)?.type;
    if (type === undefined) {
      throw withProblem(
        new PreconditionError(
          `the source "${id}" is not in your source registry; add it with \`rig sources add\``,
        ),
        { code: "source_missing", items: [id] },
      );
    }
    this[type].add(id);
  }

  /** A new MCP server typed at the prompt, built like `rig sources add`. */
  async addNewMcp(id: string, command: string, args: string[], env: string[]): Promise<void> {
    checkId(id, "source");
    if (this.#existing(id) !== undefined || this.additions.has(id)) {
      throw new UsageError(`a source named "${id}" already exists`);
    }
    const input = await buildEntry(
      id,
      { mcpCommand: command, arg: args, env, header: [], readTool: [] },
      this.#cwd,
    );
    this.additions.set(id, checkedEntry(id, input));
    this.mcp.add(id);
  }

  addAvoided(domain: string): void {
    this.avoid.add(checkDomain(domain, "--avoid"));
  }

  /** A site can't be both; a page there would be refused by the learner's own choice. */
  checkAvoided(): void {
    for (const domain of this.domains) {
      if (hostAllowed(domain, [...this.avoid])) {
        throw new UsageError(
          `${domain} is both a site to use and a site to avoid; remove one of them`,
        );
      }
    }
  }

  addDomain(domain: string): void {
    this.domains.add(checkDomain(domain));
  }

  /**
   * A starting page: normalized, and its host added to the web domains exactly (not its parent
   * domain) unless an allowed domain already covers it. Run after every `--web` domain is in.
   */
  addPage(value: string): void {
    const page = normalizeStartPage(value);
    if (this.pages.includes(page)) {
      return;
    }
    this.pages.push(page);
    const host = new URL(page).hostname;
    if (!hostAllowed(host, [...this.domains])) {
      this.domains.add(host);
      this.pageDomains.push(host);
    }
  }

  toArgs(): InterviewSources {
    return {
      local: [...this.local],
      mcp: [...this.mcp],
      web: { domains: [...this.domains], search: this.search },
    };
  }
}

/** With research: sites to prefer and to avoid, pages to start from, then the learner's notes. */
async function askResearchSources(
  prompter: Prompter,
  registry: SourceRegistry,
  sources: Sources,
): Promise<void> {
  const trusted = await prompter.input("Sites you already trust? (comma-separated, optional)");
  for (const domain of list(trusted)) {
    sources.addDomain(domain);
  }
  const avoided = await prompter.input("Sites to avoid? (comma-separated, optional)");
  for (const domain of list(avoided)) {
    sources.addAvoided(domain);
  }
  await askPages(prompter, sources);
  await askOwnSources(prompter, registry, sources);
}

/** Asks for the learner's own sources: registered ones, new folders and servers. */
async function askOwnSources(prompter: Prompter, registry: SourceRegistry, sources: Sources) {
  const registered = Object.entries(registry).sort(([a], [b]) => (a < b ? -1 : 1));
  if (registered.length > 0) {
    const chosen = await prompter.checkbox(
      "Which of your registered sources may the rig use?",
      registered.map(([id, entry]) => ({ name: `${id} (${entry.type})`, value: id })),
    );
    for (const id of chosen) {
      const entry = registry[id];
      if (entry?.type === "local") {
        sources.local.add(id);
      } else if (entry?.type === "mcp") {
        sources.mcp.add(id);
      }
    }
  }
  while (
    await prompter.confirm("Add a folder of your own notes as a source?", { default: false })
  ) {
    const id = await prompter.input("Source id for the folder (for example my-notes):", {
      required: true,
    });
    const dir = await prompter.input("Folder path:", { required: true });
    await sources.addLocal(id.trim(), dir.trim());
  }
  while (await prompter.confirm("Add an MCP server as a source?", { default: false })) {
    const id = (await prompter.input("Source id for the server:", { required: true })).trim();
    const command = (
      await prompter.input("Program that starts the server:", { required: true })
    ).trim();
    const args = list(await prompter.input("Its arguments (space-separated, optional):"));
    const env: string[] = [];
    for (const key of list(
      await prompter.input("Names of environment variables it needs (optional):"),
    )) {
      env.push(`${key}=${await prompter.password(`Value of ${key}:`)}`);
    }
    await sources.addNewMcp(id, command, args, env);
  }
}

/** Asks for sources at the prompt without research: the learner's own, then web access. */
async function askSources(prompter: Prompter, registry: SourceRegistry, sources: Sources) {
  await askOwnSources(prompter, registry, sources);
  for (const domain of list(
    await prompter.input("Web domains the rig may read (comma-separated, optional):"),
  )) {
    sources.addDomain(domain);
  }
  sources.search = await prompter.confirm(
    "Allow web search to find pages? (search results are never cited)",
    { default: false },
  );
  await askPages(prompter, sources);
}

/** Asks for starting pages, one URL per answer, until an empty answer. */
async function askPages(prompter: Prompter, sources: Sources): Promise<void> {
  let question = "Specific pages to start from? (one URL per line, optional)";
  for (;;) {
    const value = answer(await prompter.input(question));
    if (value === undefined) {
      return;
    }
    sources.addPage(value);
    question = "Another page? (empty to finish)";
  }
}

/**
 * Runs the interview. Without a prompter every answer comes from the flags and a missing topic
 * is exit 2; with one, missing answers are asked. Sources and starting pages are asked only
 * when no source flag (`--web`, `--search`, `--local`, `--mcp`, `--url`) was given.
 */
export async function runInterview(input: InterviewInput): Promise<InterviewResult> {
  const { flags, prompter } = input;
  const ask = async (flag: string | undefined, question: string): Promise<string | undefined> =>
    flag !== undefined
      ? answer(flag)
      : prompter === undefined
        ? undefined
        : answer(await prompter.input(question));

  let topic = answer(flags.topic);
  if (topic === undefined && prompter !== undefined) {
    topic = answer(
      await prompter.input("What do you want to learn?", {
        required: true,
        validate: (value) => (value.trim() === "" ? "the topic is required" : true),
      }),
    );
  }
  if (topic === undefined) {
    throw new UsageError(
      "the topic is required: pass --topic <text> (and optionally --goal, --prior, --time, --compare)",
    );
  }
  const research = flags.research === true;
  const avoid = flags.avoid ?? [];
  if (!research && avoid.length > 0) {
    throw new UsageError("--avoid needs research; leave out --avoid or --no-research");
  }
  if (research) {
    input.say?.(ANSWERS_NOTICE);
  }
  const goal = await ask(flags.goal, "What is your goal? (optional)");
  const prior = await ask(flags.prior, "What do you already know about it? (optional)");
  const time = await ask(flags.time, "How much time do you have? (optional)");
  const compare = await ask(
    flags.compare,
    "Compare it with something you already know? (optional, for example a related subject)",
  );
  const license =
    flags.license !== undefined
      ? answer(flags.license)
      : prompter === undefined
        ? undefined
        : answer(await prompter.input("Content license:", { default: DEFAULT_RIG_LICENSE }));

  const sources = new Sources(input.registry, input.cwd, input.now ?? (() => new Date()));
  for (const pair of flags.local) {
    const eq = pair.indexOf("=");
    if (eq <= 0 || eq === pair.length - 1) {
      throw new UsageError(`--local expects <id>=<folder>; got "${pair}"`);
    }
    await sources.addLocal(pair.slice(0, eq), pair.slice(eq + 1));
  }
  for (const id of flags.mcp) {
    sources.addMcp(id);
  }
  for (const id of input.registered ?? []) {
    sources.addRegistered(id);
  }
  for (const domain of flags.web) {
    sources.addDomain(domain);
  }
  for (const domain of avoid) {
    sources.addAvoided(domain);
  }
  for (const page of flags.url) {
    sources.addPage(page);
  }
  // Research always searches, and lessons never do, so the flag means nothing there.
  const searchFlag = research ? undefined : flags.search;
  const anySourceFlag =
    flags.local.length > 0 ||
    flags.mcp.length > 0 ||
    flags.web.length > 0 ||
    flags.url.length > 0 ||
    avoid.length > 0 ||
    searchFlag !== undefined;
  if (searchFlag !== undefined) {
    sources.search = searchFlag;
  }
  if (!anySourceFlag && prompter !== undefined) {
    await (research ? askResearchSources : askSources)(prompter, input.registry, sources);
  }
  sources.checkAvoided();

  return {
    args: {
      id: input.id,
      topic,
      ...(goal === undefined ? {} : { goal }),
      ...(prior === undefined ? {} : { prior }),
      ...(time === undefined ? {} : { time }),
      ...(compare === undefined ? {} : { compare: { familiar: compare } }),
      ...(license === undefined ? {} : { license }),
      sources: sources.toArgs(),
      ...(research ? { research: true } : {}),
      ...(sources.avoid.size === 0 ? {} : { avoid: [...sources.avoid] }),
      ...(sources.pages.length === 0 ? {} : { startPages: [...sources.pages] }),
    },
    additions: [...sources.additions].map(([id, entry]) => ({ id, entry })),
    pageDomains: [...sources.pageDomains],
  };
}

/** The redacted lines describing registry additions. */
export function describeAdditions(additions: readonly SourceAddition[]): string[] {
  return additions.map(({ id, entry }) => `  ${describeEntry(id, redactRegistryEntry(entry))}`);
}

/**
 * Confirms registry additions: `--yes`, or "yes" at the prompt. Without a terminal and without
 * `--yes` → exit 2. Secret values are never shown.
 */
export async function confirmAdditions(
  additions: readonly SourceAddition[],
  options: { readonly yes?: boolean; readonly prompter?: Prompter },
  write: (line: string) => void,
): Promise<void> {
  if (additions.length === 0) {
    return;
  }
  write("These sources will be added to your source registry:");
  for (const line of describeAdditions(additions)) {
    write(line);
  }
  if (options.yes === true) {
    return;
  }
  if (options.prompter === undefined) {
    throw new UsageError(
      "pass --yes to add these sources, or add them first with `rig sources add`",
    );
  }
  if (!(await options.prompter.confirm("Add them?", { default: true }))) {
    throw new UsageError(
      "the sources were not added, so the rig was not created; add them with `rig sources add`, or leave them out",
    );
  }
}
