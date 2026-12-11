import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { main } from "./run.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

process.exitCode = await main(process.argv.slice(2), {
  async listFiles() {
    const { stdout } = await execa(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
      { cwd: repoRoot },
    );
    return [...new Set(stdout.split("\0").filter((path) => path.length > 0))];
  },
  async readText(path) {
    try {
      return await readFile(join(repoRoot, path), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return undefined;
      }
      throw error;
    }
  },
  async loadConfig(name) {
    return JSON.parse(await readFile(new URL(`./config/${name}`, import.meta.url), "utf8"));
  },
  stdout: process.stdout,
  stderr: process.stderr,
});
