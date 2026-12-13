import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contentIdSchema, splitFrontMatter } from "@learn-rig/contract";
import semver from "semver";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { MAX_INSTRUCTIONS_BYTES } from "../agent/types.js";

/** `packages/runner/skills/`, from both `src/skills/` and `dist/skills/`. */
export const SKILLS_DIR = fileURLToPath(new URL("../../skills/", import.meta.url));

/** The file name of an op's skill. */
export const SKILL_FILE = "SKILL.md";

const skillFrontMatterSchema = z.strictObject({
  op: contentIdSchema,
  version: z.string().refine((value) => semver.valid(value) !== null, {
    message: "version must be semver",
  }),
  description: z.string().min(1).max(500),
});
export type SkillFrontMatter = z.infer<typeof skillFrontMatterSchema>;

/** A skill file is missing or does not match its op: a packaging bug (exit 1). */
export class SkillError extends Error {
  override readonly name = "SkillError";
}

export interface LoadedSkill {
  readonly meta: SkillFrontMatter;
  /** The body: the op's instructions to the agent (`AgentRunSpec.instructions`). */
  readonly instructions: string;
  readonly path: string;
}

/**
 * Loads `<dir>/<op>/SKILL.md` (one skill per op, versioned with the op). The front matter must
 * name the op and the op definition's version; the body must be non-empty and at most 256 KiB.
 */
export async function loadSkill(
  op: string,
  expectedVersion: string,
  dir: string = SKILLS_DIR,
): Promise<LoadedSkill> {
  const path = join(dir, op, SKILL_FILE);
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (cause) {
    throw new SkillError(`the skill for op "${op}" is missing (${path})`, { cause });
  }
  const split = splitFrontMatter(text);
  if (split.frontMatter === undefined) {
    throw new SkillError(
      `${path}: the skill must start with front matter (op, version, description)`,
    );
  }
  let raw: unknown;
  try {
    raw = parseYaml(split.frontMatter);
  } catch (cause) {
    throw new SkillError(`${path}: invalid front matter`, { cause });
  }
  const parsed = skillFrontMatterSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SkillError(
      `${path}: ${issue?.path.join(".") ?? ""} ${issue?.message ?? "invalid front matter"}`,
    );
  }
  if (parsed.data.op !== op) {
    throw new SkillError(`${path}: the skill names op "${parsed.data.op}", not "${op}"`);
  }
  if (parsed.data.version !== expectedVersion) {
    throw new SkillError(
      `${path}: skill version ${parsed.data.version} does not match op version ${expectedVersion}`,
    );
  }
  const instructions = split.body.trim();
  if (instructions === "") {
    throw new SkillError(`${path}: the skill has no instructions`);
  }
  if (Buffer.byteLength(instructions, "utf8") > MAX_INSTRUCTIONS_BYTES) {
    throw new SkillError(`${path}: the skill is larger than ${MAX_INSTRUCTIONS_BYTES} bytes`);
  }
  return { meta: parsed.data, instructions: `${instructions}\n`, path };
}
