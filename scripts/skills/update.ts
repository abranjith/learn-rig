import { isUtf8 } from "node:buffer";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execa } from "execa";
import {
  commitSha,
  compareToLock,
  hashBytes,
  lockSchema,
  repositoryUrl,
  serializeLock,
  skillName,
} from "./lock.ts";
import { applySync } from "./sync.ts";
import { readTree, statIfPresent } from "./tree.ts";

export class UsageError extends Error {}
export function resolveBash(override: string | undefined, platform: string, execPath: string) {
  if (override) return override;
  return platform === "win32" ? join(execPath, "../../../bin/bash.exe") : "bash";
}
export const defaults = {
  root: "skills",
  async run(command: string, args: string[], cwd?: string) {
    const result = await execa(command, args, {
      ...(cwd ? { cwd } : {}),
      env: {
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "core.autocrlf",
        GIT_CONFIG_VALUE_0: "false",
      },
    });
    return result.stdout;
  },
  rename: fs.rename,
  readTree,
  sync: async () => {
    await applySync({ quiet: true });
  },
};
interface Options {
  name: string;
  commit: string;
  source?: string;
  repository?: string;
}

/** Run the pinned installer outside the live folder. Keep backups until sync succeeds. */
export async function updateVendoredSkill(
  { name, commit, source, repository }: Options,
  deps = defaults,
) {
  if (!skillName.safeParse(name).success) throw new UsageError("Invalid skill name");
  if (!commitSha.safeParse(commit).success)
    throw new UsageError("Supply a full commit (40 lowercase hex characters)");
  const lockPath = join(deps.root, "skills.lock.json");
  const original = await fs.readFile(lockPath);
  const lock = lockSchema.parse(JSON.parse(original.toString()));
  const previous = Object.hasOwn(lock.skills, name) ? lock.skills[name] : undefined;
  const url = previous?.repository ?? repository;
  if (!url || !repositoryUrl.safeParse(url).success || (repository && url !== repository))
    throw new UsageError(
      "Use --repository https://github.com/owner/repo.git for a new skill and keep the locked repository",
    );
  const dest = join(deps.root, name);
  const existing = await statIfPresent(dest);
  if (existing && (!previous || !existing.isDirectory()))
    throw Error(`Refusing to replace ${dest}`);
  const temp = await fs.mkdtemp(join(tmpdir(), "learn-rig-"));
  try {
    const checkout = source ? resolve(source) : join(temp, "checkout");
    const git = (...args: string[]) => deps.run("git", ["-C", checkout, ...args]);
    if (source) {
      if ((await git("rev-parse", "HEAD")) !== commit || (await git("status", "--porcelain")))
        throw Error("Use a clean checkout at the requested commit");
    } else {
      await deps.run("git", ["clone", "--no-checkout", url, checkout]);
      await git("checkout", "--detach", commit);
    }
    const override = process.env.LEARN_RIG_BASH;
    const bash = resolveBash(
      override,
      process.platform,
      process.platform === "win32" && !override ? await deps.run("git", ["--exec-path"]) : "",
    );
    const stage = await fs.mkdtemp(join(resolve(deps.root), ".install-"));
    const backup = join(stage, ".old");
    const installed = join(stage, name);
    let preserve = false;
    try {
      await deps.run(bash, ["install.sh", name, "--dest", stage], checkout);
      const files = await deps.readTree(installed);
      if (!files.has("SKILL.md")) throw Error("Installer did not provide SKILL.md");
      for (const [path, bytes] of files)
        if (!isUtf8(bytes) || bytes.includes(0)) throw Error(`Expected UTF-8 text in ${path}`);
      const pkg = files.get("package.json");
      const version = pkg
        ? (JSON.parse(new TextDecoder().decode(pkg)).version ?? "unversioned")
        : "unversioned";
      const changes = compareToLock(
        previous ?? { repository: url, path: name, commit, version, files: {} },
        files,
      );
      lock.skills[name] = {
        repository: url,
        path: name,
        commit,
        version,
        files: Object.fromEntries([...files].map(([path, b]) => [path, hashBytes(b)])),
      };
      const next = join(stage, "next.json");
      await fs.writeFile(next, serializeLock(lock));
      if (existing) await deps.rename(dest, backup);
      let swapped = false,
        locked = false;
      try {
        await deps.rename(installed, dest);
        swapped = true;
        await deps.rename(next, lockPath);
        locked = true;
        await deps.sync();
      } catch (error) {
        preserve = true;
        if (locked) await fs.writeFile(lockPath, original);
        if (swapped) await fs.rename(dest, installed);
        if (existing) await fs.rename(backup, dest);
        preserve = false;
        throw error;
      }
      return [
        `${name} ${commit} v${version} (${files.size} files)`,
        ...changes.map(
          ({ kind, path }) =>
            `${{ extra: "added", missing: "removed", changed: "changed" }[kind]} ${path}`,
        ),
      ].join("\n");
    } finally {
      if (!preserve) await fs.rm(stage, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
