// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createScriptedAdapter } from "@learn-rig/runner";
import { describe, expect, it } from "vitest";
import { gitRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

const USAGE = {
  type: "usage" as const,
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0.01,
};

/** A scripted Designer that edits one staged file. */
function editing(file: string, edit: (text: string) => string) {
  return createScriptedAdapter({
    script: (spec) => {
      const path = join(spec.profile.workspace, file);
      let text = "";
      try {
        text = readFileSync(path, "utf8");
      } catch {
        // A new file.
      }
      writeFileSync(path, edit(text));
      return [USAGE];
    },
  });
}

describe("rig revise", { timeout: 60_000 }, () => {
  it("on an approved rig prints the change list, the diff after approval and how to drop it", async () => {
    const repo = await gitRig("aws-mini");
    const homedir = tempDir("learn-rig-home-");
    await rig(["sources", "add", "aws-docs", "--mcp-command", "docs-server"], { homedir });
    const adapter = editing(
      "change-set.yaml",
      () => "changes:\n  - { type: rename, id: subnets-and-routing, newId: subnets }\n",
    );
    const result = await rig(["revise", repo.rigDir, "Shorter ids, please."], {
      homedir,
      env: repo.env,
      services: { adapter },
    });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain('Proposed change set ("Shorter ids, please."):');
    expect(result.out).toContain("~ rename subnets-and-routing → subnets");
    expect(result.out).toContain("curriculum.yaml after approval:");
    expect(result.out).toContain("+      - id: subnets");
    expect(result.out).toMatch(/rig revert [0-9A-Z]{26}/);
    expect(result.out).toContain(`rig approve ${repo.rigDir}`);
  });

  it("on a proposed rig prints the diff and the new outline", async () => {
    const repo = await gitRig("swimming-mini");
    const path = join(repo.rigDir, "curriculum.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: approved", "status: proposed"));
    await repo.git("commit", "-qam", "propose");
    const homedir = tempDir("learn-rig-home-");
    const notes = tempDir("learn-rig-notes-");
    await rig(["sources", "add", "coaching-notes", "--local", notes], { homedir });
    const adapter = editing("curriculum.yaml", (text) =>
      text.replace("title: Breathe to the side", "title: Breathe sideways"),
    );
    const result = await rig(["revise", repo.rigDir, "A shorter title.", "--no-research"], {
      homedir,
      env: repo.env,
      services: { adapter },
    });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("-        title: Breathe to the side");
    expect(result.out).toContain("+        title: Breathe sideways");
    expect(result.out).toContain("Proposed topic list (proposed):");
  });

  it("an empty note: exit 2", async () => {
    const repo = await gitRig("aws-mini");
    const result = await rig(["revise", repo.rigDir, "  "], {
      env: repo.env,
      services: { adapter: editing("x", () => "") },
    });
    expect(result.code).toBe(2);
    expect(result.err).toContain("the note must not be empty");
  });
});
