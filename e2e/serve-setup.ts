import { once } from "node:events";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { execa } from "execa";

export const cli = fileURLToPath(new URL("../apps/cli/dist/bin.js", import.meta.url));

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

// biome-ignore lint/style/noDefaultExport: Playwright loads the setup through its default export.
export default async function startSmokeServer() {
  const root = await mkdtemp(join(tmpdir(), "learn-rig-e2e-"));
  const previousUrl = process.env.LEARN_RIG_E2E_URL;
  const previousRoot = process.env.LEARN_RIG_E2E_ROOT;
  const fixtures = new URL("../fixtures/rigs/", import.meta.url);
  const env = smokeEnv(root);
  const repo = join(root, "paper-rigs");
  let stop: (() => Promise<void>) | undefined;
  try {
    for (const name of ["aws-mini", "spanish-mini", "swimming-mini"]) {
      const folder = join(name === "swimming-mini" ? root : repo, name);
      await cp(new URL(`${name}/`, fixtures), folder, { recursive: true });
      await execa(process.execPath, [cli, "add", folder], { env });
    }
    await execa("git", ["init", "-b", "main"], { cwd: repo, env });
    await execa("git", ["add", "--", "aws-mini", "spanish-mini"], { cwd: repo, env });
    await execa("git", ["commit", "-m", "Add paper rigs"], { cwd: repo, env });
    await execa(process.execPath, [cli, "config", "set", "git-init", "ask"], { env });
    const child = execa(process.execPath, [cli, "serve", "--no-open", "--port", "0", "--json"], {
      env,
      stderr: "inherit",
      buffer: false,
    });
    const lines = createInterface({ input: child.stdout });
    const first = once(lines, "line");
    const ended = child.then(() => {
      throw new Error("rig serve exited before returning its URL");
    });
    stop = async () => {
      lines.close();
      child.kill("SIGTERM");
      await child.catch(() => undefined);
    };
    const [line] = await Promise.race([first, ended]);
    const { url } = JSON.parse(line);
    if (typeof url !== "string" || !url.startsWith("http://127.0.0.1:"))
      throw new Error("invalid rig serve URL");
    process.env.LEARN_RIG_E2E_URL = url;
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
