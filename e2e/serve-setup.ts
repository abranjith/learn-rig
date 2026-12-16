import { once } from "node:events";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { execa } from "execa";

// biome-ignore lint/style/noDefaultExport: Playwright loads the setup through its default export.
export default async function startSmokeServer() {
  const root = await mkdtemp(join(tmpdir(), "learn-rig-e2e-"));
  const fixtures = new URL("../fixtures/rigs/", import.meta.url);
  const cli = fileURLToPath(new URL("../apps/cli/dist/bin.js", import.meta.url));
  const env = { LEARN_RIG_HOME: join(root, "home") };
  let stop: (() => Promise<void>) | undefined;
  try {
    for (const name of ["aws-mini", "spanish-mini", "swimming-mini"]) {
      const folder = join(root, name);
      await cp(new URL(`${name}/`, fixtures), folder, { recursive: true });
      await execa(process.execPath, [cli, "add", folder], { env });
    }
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
    return async () => {
      await stop?.();
      delete process.env.LEARN_RIG_E2E_URL;
      await rm(root, { recursive: true, force: true });
    };
  } catch (error) {
    await stop?.();
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}
