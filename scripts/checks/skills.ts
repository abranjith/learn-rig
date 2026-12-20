import { isUtf8 } from "node:buffer";
import { parseCatalogueNames, parseSkillFrontMatter } from "../skills/catalogue.ts";
import { compareToLock, type Library, lockSchema } from "../skills/lock.ts";
import { planSync, type Target } from "../skills/sync.ts";
import { extractVoiceBlock, renderVoiceBlock, voiceOps, voicePath } from "../skills/voice-block.ts";
import type { CheckDeps } from "./run.ts";
import type { Violation } from "./types.ts";

interface Input {
  lock: string;
  readme: string;
  folders: Library;
  targets?: Target[];
  ops?: Record<string, string | undefined>;
}
const lockPath = "skills/skills.lock.json",
  catalogue = "skills/README.md";
export async function readSkills(deps: CheckDeps): Promise<Input> {
  const folders: Library = new Map();
  for (const name of (await deps.listSkillFolders?.()) ?? []) folders.set(name, new Map());
  for (const file of await deps.listTree("skills")) {
    const name = file.split("/")[1];
    if (!name || file === `skills/${name}`) continue;
    const files = folders.get(name) ?? new Map();
    files.set(file.slice(`skills/${name}/`.length), await deps.readBytes(file));
    folders.set(name, files);
  }
  const ops: Record<string, string | undefined> = {};
  for (const op of voiceOps) ops[op] = await deps.readText(`packages/runner/skills/${op}/SKILL.md`);
  return {
    folders,
    ops,
    targets: (await deps.readTargets?.()) ?? [],
    lock: (await deps.readText(lockPath)) ?? "",
    readme: (await deps.readText(catalogue)) ?? "",
  };
}

export function checkSkills({ lock, readme, folders, targets = [], ops }: Input) {
  const issues: Violation[] = [];
  function report(file: string, message: string, line = 0) {
    issues.push({ check: "skills", file, line, message, match: file });
  }
  let parsed: ReturnType<typeof lockSchema.parse> | undefined;
  try {
    parsed = lockSchema.parse(JSON.parse(lock));
  } catch {
    report(lockPath, "Restore the lock or run pnpm skills:update visual-explainer <commit>");
  }
  for (const [name, entry] of Object.entries(parsed?.skills ?? {})) {
    const files = folders.get(name);
    const fix = `run pnpm skills:update ${name} ${entry.commit}`;
    if (!files) report(`skills/${name}`, `Missing folder, ${fix}`);
    else
      for (const { kind, path } of compareToLock(entry, files))
        report(`skills/${name}/${path}`, `${kind}, ${fix}`);
  }
  const names = new Set<string>();
  for (const { name, line } of parseCatalogueNames(readme)) {
    if (!folders.has(name) || names.has(name))
      report(catalogue, `Remove stale or duplicate catalogue row for ${name}`, line);
    names.add(name);
  }
  for (const [name, files] of folders) {
    const dir = `skills/${name}/`;
    if (!names.has(name)) report(catalogue, `Please add a catalogue row for ${name}`);
    for (const [path, bytes] of files)
      if (!isUtf8(bytes) || bytes.includes(0)) report(dir + path, "Save this file as UTF-8");
    const skill = files.get("SKILL.md");
    if ((!skill && parsed?.skills[name]?.files["SKILL.md"]) || (skill && !isUtf8(skill))) continue;
    try {
      if (parseSkillFrontMatter(new TextDecoder().decode(skill)).name !== name)
        throw Error("Name mismatch");
    } catch {
      report(
        `${dir}SKILL.md`,
        `Provide name ${name}, a single-line description and skill instructions`,
      );
    }
  }
  for (const target of targets)
    for (const { kind, name, path } of planSync(folders, target))
      if (kind !== "unchanged")
        report(
          [target.dir.replaceAll("\\", "/"), name, path].filter(Boolean).join("/"),
          `${kind === "conflict" ? "Move unmanaged folder aside, then " : `${kind}, `}run pnpm skills:sync`,
        );
  if (ops && (folders.has("learn-rig-voice") || Object.values(ops).some(Boolean))) {
    const source = folders.get("learn-rig-voice")?.get("references/content-voice.md");
    if (!source) report(voicePath, "Restore the learner voice rules");
    else {
      const expected = renderVoiceBlock(new TextDecoder().decode(source));
      for (const op of voiceOps)
        if (extractVoiceBlock(ops[op] ?? "") !== expected)
          report(`packages/runner/skills/${op}/SKILL.md`, `Copy the voice block from ${voicePath}`);
    }
  }
  return issues;
}
