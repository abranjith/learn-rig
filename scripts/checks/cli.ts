import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { readTargets } from "../skills/sync.ts";
import { listTree } from "../skills/tree.ts";
import { main } from "./run.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

process.exitCode = await main(process.argv.slice(2), {
  readTargets: async () =>
    (await readTargets(repoRoot)).map((target) => ({
      ...target,
      dir: relative(repoRoot, target.dir),
    })),
  async listSkillFolders() {
    return (await readdir(join(repoRoot, "skills"), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  },
  listTree: async (dir) => (await listTree(join(repoRoot, dir))).map((file) => `${dir}/${file}`),
  readBytes: (path) => readFile(join(repoRoot, path)),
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
