// @module-tag git
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { expect, it } from "vitest";
import { usageEvent, workspaceAgent } from "../../../packages/runner/test/helpers/test-ops.js";
import {
  fakeWeb,
  goodPages,
  propose,
  topicsIn,
} from "../../../packages/runner/test/helpers/web.js";
import { isolatedGitEnv } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

const SPANISH = fileURLToPath(new URL("../../../fixtures/rigs/spanish-mini", import.meta.url));

const CHAPTER = `changes:
  - type: add-track
    track:
      id: past-tenses
      title: The past
      nodes:
        - { id: past-overview, title: Two pasts at a glance, role: overview, summary: Why there are two. }
        - { id: preterite, title: Finished actions, summary: What happened once. }
        - { id: past-boss, title: Tell what happened, role: boss, requires: [preterite] }
`;

it("revise, plan, edit, approve and undo work in sequence on a real course", async () => {
  const rigDir = join(tempDir("learn-rig-flow-"), "spanish-mini");
  cpSync(SPANISH, rigDir, { recursive: true });
  const home = tempDir("learn-rig-home-");
  const env = isolatedGitEnv();
  const git = async (...args: string[]) =>
    (await execa("git", args, { cwd: rigDir, env, windowsHide: false })).stdout;
  await git("init", "-q");
  await git("add", "-A");
  await git("commit", "-qm", "course");
  const web = fakeWeb();
  const adapter = workspaceAgent((ws) => {
    if (existsSync(join(ws.dir, "topics.json"))) {
      for (const { id } of topicsIn(ws)) propose(web, ws, id, goodPages(id));
    } else {
      ws.write("change-set.yaml", CHAPTER);
    }
    return [usageEvent(0.1)];
  });
  const run = (...args: string[]) =>
    rig(args, { env, homedir: home, services: { adapter, openWeb: web.env } });
  const lesson = join(rigDir, "nodes/ser-uses/L0.md");
  const before = readFileSync(lesson, "utf8");

  const revised = await run("revise", rigDir, "Add a chapter on the past");
  expect(revised.err).toBe("");
  expect(revised.code).toBe(0);
  expect(revised.out).toContain("Chapter: The past (new)");
  expect(revised.out).toContain("Changes are ready. Nothing in the rig has changed yet.");
  expect((await run("validate", rigDir)).code).toBe(0);

  const plan = await run("plan", rigDir);
  expect(plan.out).toContain('You asked: "Add a chapter on the past"');
  // Two topics need sources, the challenge doesn't.
  expect(plan.out.match(/^ +\* /gm)).toHaveLength(2 * goodPages("t").length);

  const approved = await run("approve", rigDir);
  expect(approved.err).toBe("");
  expect(approved.code).toBe(0);
  expect(approved.out).toContain('+ add chapter "The past" (past-tenses) with 3 topics');
  expect((await run("validate", rigDir)).code).toBe(0);
  const outline = readFileSync(join(rigDir, "curriculum.yaml"), "utf8");
  expect(outline).toContain("past-tenses");
  expect(outline).not.toContain("pendingChangeSet");
  expect(readFileSync(lesson, "utf8")).toBe(before);

  // The course has one depth, so there is nothing deeper to plan.
  expect((await run("revise", rigDir, "--deepen", "past-tenses")).code).toBe(2);
  const again = await run("revise", rigDir, "Another one", "--no-research");
  expect(again.code).toBe(0);
  expect(readFileSync(join(rigDir, "curriculum.yaml"), "utf8")).toContain("Another one");
  const dropped = await run("plan", "edit", rigDir, "--discard-changes");
  expect(dropped.out).toContain("the waiting changes were dropped; the rig is as it was");
  expect(readFileSync(join(rigDir, "curriculum.yaml"), "utf8")).toBe(outline);
}, 90_000);
