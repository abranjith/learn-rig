import { once } from "node:events";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { execa } from "execa";

export const cli = fileURLToPath(new URL("../apps/cli/dist/bin.js", import.meta.url));

const fakeClaude = fileURLToPath(
  new URL("../packages/runner/test/fixtures/fake-claude.mjs", import.meta.url),
);
/** The grade agent's answers, one per run: round 1, then round 2 (FEAT-012). */
export const GRADE_FIXTURES = ["grade-round-1.jsonl", "grade-round-2.jsonl"].map((name) =>
  fileURLToPath(new URL(`fixtures/${name}`, import.meta.url)),
);

/** What the fake agent prints and writes; see `fake-claude.mjs` for the fields. */
export interface FakeAgent {
  readonly sequence?: readonly string[];
  readonly fixture?: string;
  readonly outputs?: readonly Readonly<Record<string, string>>[];
  readonly delayMs?: number;
}

/**
 * Puts a fake `claude` on a new PATH folder: a POSIX script and a `claude.cmd` for Windows, both
 * running `program` (`fake-claude.mjs`) with its config. The real agent is never used.
 */
export async function installFakeClaude(root: string, agent: object, program = fakeClaude) {
  const folder = join(root, "fake-claude");
  const bin = join(folder, "bin");
  const config = join(folder, "config.json");
  await mkdir(bin, { recursive: true });
  await writeFile(config, JSON.stringify(agent));
  const script = join(bin, "claude");
  await writeFile(script, `#!/bin/sh\nexec "${process.execPath}" "${program}" "${config}" "$@"\n`);
  await chmod(script, 0o755);
  await writeFile(
    join(bin, "claude.cmd"),
    `@"${process.execPath}" "${program}" "${config}" %*\r\n`,
  );
  return bin;
}

/** The environment with `folder` first on PATH (whatever the variable's case on Windows). */
export function withPathFirst(folder: string): Record<string, string> {
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  return { [key]: `${folder}${delimiter}${process.env[key] ?? ""}` };
}

/** The environment with every PATH folder that holds a `claude` left out. */
export function withoutAgent(): Record<string, string> {
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  const names = ["claude", "claude.exe", "claude.cmd", "claude.bat"];
  const folders = (process.env[key] ?? "")
    .split(delimiter)
    .filter((folder) => !names.some((name) => existsSync(join(folder, name))));
  return { [key]: folders.join(delimiter) };
}

type SmokeEnv = ReturnType<typeof smokeEnv>;
export function smokeEnv(root: string) {
  return {
    LEARN_RIG_HOME: join(root, "home"),
    GIT_CONFIG_GLOBAL: join(root, "unused-gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Learn Rig Smoke Test",
    GIT_AUTHOR_EMAIL: "smoke@example.invalid",
    GIT_COMMITTER_NAME: "Learn Rig Smoke Test",
    GIT_COMMITTER_EMAIL: "smoke@example.invalid",
  };
}

async function addSmokeRigs(root: string, env: SmokeEnv) {
  const fixtures = new URL("../fixtures/rigs/", import.meta.url);
  const repo = join(root, "paper-rigs");
  for (const name of ["aws-mini", "spanish-mini", "swimming-mini"]) {
    const folder = join(name === "swimming-mini" ? root : repo, name);
    await cp(new URL(`${name}/`, fixtures), folder, { recursive: true });
    await execa(process.execPath, [cli, "add", folder], { env });
  }
  await execa("git", ["init", "-b", "main"], { cwd: repo, env });
  await execa("git", ["add", "--", "aws-mini", "spanish-mini"], { cwd: repo, env });
  await execa("git", ["commit", "-m", "Add paper rigs"], { cwd: repo, env });
}

// biome-ignore lint/style/noDefaultExport: Playwright loads the setup through its default export.
export default function startSmokeServer() {
  return startServer(addSmokeRigs, { sequence: GRADE_FIXTURES });
}

/** The agent that makes a whole small course, and the fake pages it reads. */
export const COURSE_AGENT = fileURLToPath(new URL("support/course-agent.mjs", import.meta.url));
export const PAGES_PRELOAD = new URL("support/pages-preload.mjs", import.meta.url).href;

/** Starts `rig serve` and waits for its address. `command` is what runs `rig`. */
export async function launchServer(
  env: Record<string, string>,
  { command = [cli], onLog }: { command?: readonly string[]; onLog?: (text: string) => void } = {},
) {
  const child = execa(
    process.execPath,
    [...command, "serve", "--no-open", "--port", "0", "--json"],
    {
      env,
      stderr: onLog === undefined ? "inherit" : "pipe",
      buffer: false,
    },
  );
  child.stderr?.on("data", (chunk) => onLog?.(String(chunk)));
  const lines = createInterface({ input: child.stdout });
  /** Ends the server: as a closed app does, or as a crash with `SIGKILL`. */
  const stop = async (signal: "SIGTERM" | "SIGKILL" = "SIGTERM") => {
    lines.close();
    child.kill(signal);
    await child.catch(() => undefined);
  };
  try {
    const ended = child.then(() => {
      throw new Error("rig serve exited before returning its URL");
    });
    const [line] = await Promise.race([once(lines, "line"), ended]);
    const { url } = JSON.parse(line);
    if (typeof url !== "string" || !url.startsWith("http://127.0.0.1:"))
      throw new Error("invalid rig serve URL");
    return { url, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

export interface ServerOptions {
  /** The program that stands in for `claude`; it gets the path of `agent` as its first argument. */
  readonly program?: string;
  /** A module that Node loads first in the server and in every command it starts. */
  readonly preload?: string;
  /** Without an agent, `claude` isn't on PATH at all. */
  readonly installAgent?: boolean;
}

/** Starts `rig serve` with its own home, the courses that `addRigs` adds and a fake agent. */
export async function startServer(
  addRigs: (root: string, env: SmokeEnv) => Promise<void>,
  agent: object | ((root: string) => object),
  { program, preload, installAgent = true }: ServerOptions = {},
) {
  const root = await mkdtemp(join(tmpdir(), "learn-rig-e2e-"));
  const previousUrl = process.env.LEARN_RIG_E2E_URL;
  const previousRoot = process.env.LEARN_RIG_E2E_ROOT;
  const env = smokeEnv(root);
  let stop: (() => Promise<void>) | undefined;
  try {
    await addRigs(root, env);
    await execa(process.execPath, [cli, "config", "set", "git-init", "ask"], { env });
    const config = typeof agent === "function" ? agent(root) : agent;
    const path = installAgent
      ? withPathFirst(await installFakeClaude(root, config, program))
      : withoutAgent();
    const server = await launchServer(
      { ...env, ...path },
      { command: [...(preload === undefined ? [] : ["--import", preload]), cli] },
    );
    stop = server.stop;
    process.env.LEARN_RIG_E2E_URL = server.url;
    process.env.LEARN_RIG_E2E_ROOT = root;
    return async () => {
      await stop?.();
      if (previousUrl === undefined) delete process.env.LEARN_RIG_E2E_URL;
      else process.env.LEARN_RIG_E2E_URL = previousUrl;
      if (previousRoot === undefined) delete process.env.LEARN_RIG_E2E_ROOT;
      else process.env.LEARN_RIG_E2E_ROOT = previousRoot;
      await rm(root, { recursive: true, force: true });
    };
  } catch (error) {
    await stop?.();
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}
