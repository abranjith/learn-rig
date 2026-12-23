import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadSkill, SKILLS_DIR, SkillError } from "../../src/skills/load.js";

const FIXTURES = fileURLToPath(new URL("../fixtures/skills/", import.meta.url));

describe("loadSkill", () => {
  it("loads a fixture skill's instructions", async () => {
    const skill = await loadSkill("fixture-op", "1.2.0", FIXTURES);
    expect(skill.meta).toEqual({
      op: "fixture-op",
      version: "1.2.0",
      description: "A fixture skill for loader tests.",
    });
    expect(skill.instructions).toBe("Write one line of text.\n");
  });

  it("refuses a version mismatch", async () => {
    await expect(loadSkill("fixture-op", "1.3.0", FIXTURES)).rejects.toThrow(
      /does not match op version/,
    );
  });

  it("refuses a skill that names another op", async () => {
    await expect(loadSkill("wrong-op", "1.0.0", FIXTURES)).rejects.toThrow(
      /names op "someone-else"/,
    );
  });

  it("refuses an empty body and a missing front matter", async () => {
    await expect(loadSkill("empty-op", "1.0.0", FIXTURES)).rejects.toThrow(/no instructions/);
    await expect(loadSkill("no-front", "1.0.0", FIXTURES)).rejects.toThrow(/front matter/);
  });

  it("refuses a missing skill", async () => {
    await expect(loadSkill("nope", "1.0.0", FIXTURES)).rejects.toThrow(SkillError);
  });

  it("refuses an oversized body", async () => {
    const dir = await mkdtemp(join(tmpdir(), "learn-rig-skill-"));
    try {
      await mkdir(join(dir, "big"));
      await writeFile(
        join(dir, "big", "SKILL.md"),
        `---\nop: big\nversion: 1.0.0\ndescription: d\n---\n${"x".repeat(256 * 1024 + 1)}\n`,
      );
      await expect(loadSkill("big", "1.0.0", dir)).rejects.toThrow(/larger than/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("refuses invalid front matter fields", async () => {
    const dir = await mkdtemp(join(tmpdir(), "learn-rig-skill-"));
    try {
      await mkdir(join(dir, "bad"));
      await writeFile(
        join(dir, "bad", "SKILL.md"),
        "---\nop: bad\nversion: one\ndescription: d\n---\nx\n",
      );
      await expect(loadSkill("bad", "1.0.0", dir)).rejects.toThrow(/semver/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("resolves the package's skills folder", () => {
    expect(SKILLS_DIR.replace(/\\/g, "/")).toMatch(/packages\/runner\/skills\/$/);
  });
});

it.each([
  ["new", "1.2.0"],
  ["revise", "1.3.0"],
  ["research", "1.1.0"],
  ["author", "1.2.0"],
  ["quiz", "1.1.0"],
  ["assess", "1.2.0"],
  ["refresh", "1.2.0"],
  ["grade", "1.1.0"],
])("loads learner-facing %s at %s", async (op, version) => {
  const skill = await loadSkill(op, version, SKILLS_DIR);
  expect(skill.instructions).toContain("<!-- learn-rig-voice:start -->");
});
