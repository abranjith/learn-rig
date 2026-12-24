import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import {
  isSameOrInside,
  type PathPlatform,
  sourceRegistrySchemaFor,
  toPathPlatform,
} from "@learn-rig/contract/node";
import lockfile from "proper-lockfile";
import { isNode, LineCounter, parseDocument } from "yaml";
import { z } from "zod";
import {
  type HomeEnv,
  HomeError,
  type HomeLayout,
  homeLayout,
  type Resolved,
  resolveHome,
  resolveLibrary,
} from "./paths.js";

/** Version of the `config.json` format. */
export const CONFIG_VERSION = 1;

function absolutePathSchema(platform: PathPlatform) {
  return z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => (platform === "win32" ? win32Absolute(value) : value.startsWith("/")), {
      message: "must be an absolute path",
    });
}

function win32Absolute(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

/** Values of the `git-init` setting: `ask` (the default) or `always`. */
export const GIT_INIT_SETTINGS = ["ask", "always"] as const;
export const gitInitSettingSchema = z.enum(GIT_INIT_SETTINGS);
export type GitInitSetting = z.infer<typeof gitInitSettingSchema>;

/** `config.json` for the given platform's path rules (data_model.md §1). */
export function configSchemaFor(platform: PathPlatform) {
  return z.strictObject({
    version: z.literal(CONFIG_VERSION),
    library: absolutePathSchema(platform).optional(),
    roots: z.array(absolutePathSchema(platform)).default([]),
    rigs: z.array(absolutePathSchema(platform)).default([]),
    sources: sourceRegistrySchemaFor(platform).default({}),
    settings: z
      .strictObject({
        agent: z.string().min(1).max(64).optional(),
        /** Whether ops may make a rig folder its own git repository without asking (FEAT-005 D3). */
        "git-init": gitInitSettingSchema.optional(),
      })
      .default({}),
  });
}

export const configSchema = configSchemaFor(toPathPlatform(process.platform));
export type Config = z.infer<typeof configSchema>;

/** The config written for a new home. */
export function defaultConfig(): Config {
  return { version: CONFIG_VERSION, roots: [], rigs: [], sources: {}, settings: {} };
}

/** `config.json` cannot be parsed or fails its schema. Never overwritten; exit code 2. */
export class ConfigError extends HomeError {
  override readonly name = "ConfigError";
  readonly file: string;
  readonly field: string | undefined;
  readonly line: number | undefined;

  constructor(file: string, problem: string, field?: string, line?: number) {
    const where = line === undefined ? file : `${file}:${line}`;
    super(
      "usage",
      `${where}${field === undefined ? "" : ` (${field})`}: ${problem}. Fix or remove the file; learn-rig never overwrites a config it cannot read`,
    );
    this.file = file;
    this.field = field;
    this.line = line;
  }
}

function lineOfOffset(text: string, offset: number): number {
  return text.slice(0, offset).split("\n").length;
}

/** The 1-based line of a JSON path, found through the YAML parser (JSON is YAML). */
function locate(text: string, path: readonly PropertyKey[]): number | undefined {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  for (let depth = path.length; depth >= 0; depth -= 1) {
    const node = doc.getIn(
      path.slice(0, depth).map((part) => (typeof part === "symbol" ? String(part) : part)),
      true,
    );
    if (isNode(node) && node.range) {
      return lineCounter.linePos(node.range[0]).line;
    }
  }
  return undefined;
}

function formatField(path: readonly PropertyKey[]): string {
  return path
    .map((part, index) =>
      typeof part === "number" ? `[${part}]` : `${index === 0 ? "" : "."}${String(part)}`,
    )
    .join("");
}

/** Parses and validates config text. Throws `ConfigError` with the file, field and line. */
export function parseConfig(text: string, file: string, platform: PathPlatform): Config {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    const position = /position (\d+)/.exec(message);
    const line = position?.[1] === undefined ? undefined : lineOfOffset(text, Number(position[1]));
    throw new ConfigError(
      file,
      `invalid JSON: ${message.split("\n")[0] ?? message}`,
      undefined,
      line,
    );
  }
  const result = configSchemaFor(platform).safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path ?? [];
    const keys = issue?.code === "unrecognized_keys" ? [...path, issue.keys[0] ?? ""] : [...path];
    throw new ConfigError(
      file,
      issue?.code === "unrecognized_keys"
        ? `unknown field \`${String(keys[keys.length - 1])}\``
        : (issue?.message ?? "invalid config"),
      keys.length === 0 ? "(root)" : formatField(keys),
      locate(text, keys),
    );
  }
  return result.data;
}

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

/** Reads `config.json` fresh. A missing file is the default config; a bad one throws. */
export async function readConfig(
  home: string,
  platform: PathPlatform = toPathPlatform(process.platform),
): Promise<Config> {
  const file = homeLayout(home, platform).config;
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (isNotFound(error)) {
      return defaultConfig();
    }
    throw error;
  }
  return parseConfig(text, file, platform);
}

/** Serialized config: stable two-space JSON with a final newline. */
export function serializeConfig(config: Config): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

/** Writes a temp file in the same folder, then renames it over the target (0600 on POSIX). */
export async function writeAtomic(
  file: string,
  text: string,
  platform: PathPlatform,
): Promise<void> {
  const temp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(temp, text, { encoding: "utf8", mode: 0o600 });
  try {
    if (platform !== "win32") {
      await chmod(temp, 0o600);
    }
    // On Windows a rename over a file another process is reading can fail briefly.
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename(temp, file);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt >= 10 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) {
          throw error;
        }
        await sleep(20 * (attempt + 1));
      }
    }
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/** How long `updateConfig` keeps trying to take the config lock. */
const LOCK_RETRY = { retries: 50, factor: 1, minTimeout: 100, maxTimeout: 100 };
/** A config lock older than this is stale (its writer died). */
const LOCK_STALE_MS = 10_000;

/**
 * Changes `config.json` safely: takes `config.json.lock`, re-reads the file, applies `mutate`,
 * validates the result, then writes it atomically. A file that cannot be parsed is never
 * overwritten (the `ConfigError` propagates). Returns the saved config.
 */
export async function updateConfig(
  home: string,
  mutate: (config: Config) => Config | undefined | null | Promise<Config | undefined | null>,
  platform: PathPlatform = toPathPlatform(process.platform),
): Promise<Config> {
  const file = homeLayout(home, platform).config;
  await mkdir(home, { recursive: true });
  let release: (() => Promise<void>) | undefined;
  try {
    release = await lockfile.lock(file, {
      realpath: false,
      lockfilePath: `${file}.lock`,
      retries: LOCK_RETRY,
      stale: LOCK_STALE_MS,
    });
  } catch (cause) {
    throw new HomeError(
      "precondition",
      `${file} is being changed by another rig command; try again in a moment`,
      { cause },
    );
  }
  try {
    const current = await readConfig(home, platform);
    const draft = structuredClone(current);
    const result = await mutate(draft);
    if (result === null) return current;
    const changed = result ?? draft;
    const text = serializeConfig(changed);
    const next = parseConfig(text, file, platform);
    await writeAtomic(file, serializeConfig(next), platform);
    return next;
  } finally {
    await release();
  }
}

export interface EnsureHomeOptions {
  readonly env: HomeEnv;
  readonly homedir: string;
  readonly platform?: PathPlatform;
  /** The installed CLI's own folder: the home may never be inside it (plan §1). */
  readonly installDir?: string;
}

/** A ready home, as every command sees it. */
export interface HomeContext {
  readonly home: Resolved;
  readonly layout: HomeLayout;
  readonly config: Config;
  readonly library: Resolved;
  readonly platform: PathPlatform;
}

async function writeIfMissing(file: string, text: string): Promise<void> {
  try {
    await writeFile(file, text, { encoding: "utf8", mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }
  }
}

/**
 * Creates the home (`config.json`, `jobs/`, `locks/`, `cache/`, `grading/` and `creating/`
 * (mode 0700), and `rigs/` when the library is the default) if needed and returns it. Idempotent. A home inside the CLI's install folder is
 * refused (exit 3); an unreadable `config.json` throws `ConfigError` (exit 2).
 */
export async function ensureHome(options: EnsureHomeOptions): Promise<HomeContext> {
  const platform = options.platform ?? toPathPlatform(process.platform);
  const home = resolveHome(options.env, options.homedir, platform);
  if (options.installDir !== undefined && isSameOrInside(platform, home.path, options.installDir)) {
    throw new HomeError(
      "precondition",
      `the learn-rig home ${home.path} is inside the installed rig package (${options.installDir}); set LEARN_RIG_HOME to a folder outside it`,
    );
  }
  const layout = homeLayout(home.path, platform);
  for (const dir of [layout.home, layout.jobs, layout.locks, layout.cache]) {
    await mkdir(dir, { recursive: true });
  }
  // The learner's answers wait here while a job runs: readable by the user only.
  for (const dir of [layout.grading, layout.creating]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (platform === "posix") await chmod(dir, 0o700);
  }
  await writeIfMissing(layout.config, serializeConfig(defaultConfig()));
  const config = await readConfig(home.path, platform);
  const library = resolveLibrary({
    env: options.env,
    ...(config.library === undefined ? {} : { setting: config.library }),
    home: home.path,
    platform,
  });
  if (library.from === "default") {
    await mkdir(library.path, { recursive: true });
  }
  return { home, layout, config, library, platform };
}
