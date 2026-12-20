import { isUtf8 } from "node:buffer";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { type Library, skillName } from "./lock.ts";
import { readTree, statIfPresent } from "./tree.ts";

const manifest = ".learn-rig-skills.json";
const managedBy = "learn-rig skills:sync";
const schema = z.strictObject({ managedBy: z.literal(managedBy), skills: z.array(skillName) });
const roots = [".claude/skills", ".agents/skills", ".pi/skills"];
export interface Target {
  dir: string;
  managed: string[];
  present: Set<string>;
  copies: Library;
}
type Action = {
  name: string;
  kind: "create" | "replace" | "remove" | "unchanged" | "conflict";
  path?: string;
};

export function planSync(source: Library, target: Target) {
  const actions: Action[] = [];
  for (const name of new Set([...source.keys(), ...target.managed])) {
    const files = source.get(name),
      copy = target.copies.get(name);
    if (!files) actions.push({ name, kind: "remove" });
    else if (!target.present.has(name)) actions.push({ name, kind: "create" });
    else if (!copy || !target.managed.includes(name)) actions.push({ name, kind: "conflict" });
    else {
      const path = [...files.keys(), ...copy.keys()].find((p) => {
        const a = files.get(p),
          b = copy.get(p);
        return !a || !b || Buffer.compare(a, b) !== 0;
      });
      actions.push(path ? { name, kind: "replace", path } : { name, kind: "unchanged" });
    }
  }
  return actions;
}

/** Inspect only manifest-owned directories, even when another skill shares a name. */
export async function readTargets(root = ".", includeMissing = false) {
  const targets: Target[] = [];
  for (const relative of roots) {
    const dir = join(root, relative);
    const stat = await statIfPresent(dir);
    if (!stat && !includeMissing) continue;
    if ((await statIfPresent(dirname(dir)))?.isSymbolicLink() || (stat && !stat.isDirectory()))
      throw Error(`Unsafe target ${dir}`);
    const path = join(dir, manifest);
    const meta = await statIfPresent(path);
    if (meta && !meta.isFile()) throw Error(`Unsafe manifest ${path}`);
    const managed = meta ? schema.parse(JSON.parse(await readFile(path, "utf8"))).skills : [];
    const present = new Set(stat ? await readdir(dir) : []);
    const copies: Library = new Map();
    for (const name of managed)
      if (present.has(name)) copies.set(name, await readTree(join(dir, name)));
    targets.push({ dir, managed, present, copies });
  }
  return targets;
}

export async function personalNotes(names: string[], home: string) {
  const notes: string[] = [];
  for (const name of names)
    for (const base of [".claude/skills", ".agents/skills", ".pi/agent/skills"]) {
      const path = join(home, base, name);
      if (await statIfPresent(path))
        notes.push(`${path} may take precedence. Remove it or keep it at the same commit.`);
    }
  return notes;
}

/** Stage beside each target and retain backups across all targets until the last rename. */
export async function applySync({
  root = ".",
  home = homedir(),
  check = false,
  quiet = false,
} = {}) {
  const source: Library = new Map();
  const library = join(root, "skills");
  for (const entry of await readdir(library, { withFileTypes: true })) {
    if (entry.isFile() || entry.name.startsWith(".install-")) continue;
    const name = skillName.parse(entry.name);
    const files = await readTree(join(library, name));
    if (!files.has("SKILL.md")) throw Error(`Missing SKILL.md in ${name}`);
    for (const [path, bytes] of files)
      if (!isUtf8(bytes) || bytes.includes(0))
        throw Error(`Expected UTF-8 text in ${name}/${path}`);
    source.set(name, files);
  }
  const names = [...source.keys()].sort();
  const plans = (await readTargets(root, true)).map((target) => ({
    target,
    actions: planSync(source, target),
  }));
  const errors: string[] = [];
  for (const { target, actions } of plans)
    for (const { kind, name } of actions) {
      const path = join(target.dir, name);
      if (kind === "conflict")
        errors.push(`Move the unmanaged folder ${path} aside before running pnpm skills:sync`);
      else if (check && kind !== "unchanged")
        errors.push(`${path} needs ${kind}. Run pnpm skills:sync`);
    }
  if (errors.length) throw Error(errors.join("\n"));
  if (!check) {
    const stages: string[] = [];
    const undo: Array<() => Promise<void>> = [];
    let cleanup = true;
    try {
      for (const { target, actions } of plans) {
        if (
          actions.every((a) => a.kind === "unchanged") &&
          (await statIfPresent(join(target.dir, manifest)))
        )
          continue;
        await mkdir(target.dir, { recursive: true });
        const stage = await mkdtemp(join(target.dir, ".sync-"));
        stages.push(stage);
        for (const { name, kind } of actions) {
          if (kind === "unchanged") continue;
          const dest = join(target.dir, name),
            next = join(stage, name),
            old = join(stage, `.old-${name}`);
          for (const [path, bytes] of source.get(name) ?? []) {
            const file = join(next, path);
            await mkdir(dirname(file), { recursive: true });
            await writeFile(file, bytes);
          }
          if (target.present.has(name)) {
            await rename(dest, old);
            undo.push(() => rename(old, dest));
          } else if (await statIfPresent(dest)) throw Error(`Refusing to overwrite ${dest}`);
          if (kind !== "remove") {
            await rename(next, dest);
            undo.push(() => rename(dest, next));
          }
        }
        const path = join(target.dir, manifest),
          next = join(stage, manifest),
          backup = join(stage, ".previous");
        await writeFile(next, `${JSON.stringify({ managedBy, skills: names }, null, 2)}\n`);
        if (await statIfPresent(path)) {
          await rename(path, backup);
          undo.push(() => rename(backup, path));
        }
        await rename(next, path);
        undo.push(() => rename(path, next));
      }
    } catch (error) {
      cleanup = false;
      for (const revert of undo.reverse()) await revert();
      cleanup = true;
      throw error;
    } finally {
      if (cleanup) for (const stage of stages) await rm(stage, { recursive: true, force: true });
    }
  }
  if (!quiet)
    for (const { target, actions } of plans)
      for (const { kind, name } of actions) console.log(kind, join(target.dir, name));
  for (const note of await personalNotes(names, home)) console.log(note);
  return plans;
}
