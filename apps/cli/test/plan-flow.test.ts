// @module-tag git
import { existsSync } from "node:fs";
import { join } from "node:path";
import { execa } from "execa";
import { expect, it } from "vitest";
import { DESIGN_CURRICULUM, design } from "../../../packages/runner/test/helpers/designer.js";
import { usageEvent, workspaceAgent } from "../../../packages/runner/test/helpers/test-ops.js";
import {
  fakeWeb,
  goodPages,
  propose,
  topicsIn,
} from "../../../packages/runner/test/helpers/web.js";
import { isolatedGitEnv } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

/** Shaping and approving a plan from the first outline to the last undo (FEAT-025). */

const CURRICULUM = `${DESIGN_CURRICULUM}  - id: hitches
    title: Hitches
    nodes:
      - { id: hitches-overview, title: Hitches at a glance, role: overview }
      - { id: hitches-boss, title: Hitches review, role: boss, requires: [hitches-overview] }
`;
const PARTS = [
  { id: "l0-all", title: "First look", op: "author", args: { level: "L0" } },
  { id: "l1-all", title: "More depth", op: "author", args: { level: "L1" } },
  { id: "challenges", title: "Challenges", op: "assess", args: { what: "scenarios" } },
];
const REFERENCES = ["https://one.example.org/course", "https://two.example.com/contents"];

it("shapes a plan, approves it, changes it again and undoes every step", async () => {
  const homedir = tempDir("learn-rig-home-");
  const env = isolatedGitEnv();
  const web = fakeWeb();
  const dir = join(homedir, "learn-rig", "rigs", "tea");
  const adapter = workspaceAgent((ws) => {
    const inWorkspace = (file: string) => existsSync(join(ws.dir, file));
    if (inWorkspace("current-sources.json")) {
      ws.write(
        "curriculum.yaml",
        ws
          .read("curriculum.yaml")
          .replace(
            /( +)- (\{ ?)?id: hitches-boss/,
            "$1- { id: clove-hitch, title: The clove hitch, summary: Around a post. }\n$&",
          ),
      );
      return [usageEvent(0.1)];
    }
    if (inWorkspace("interview.json")) {
      for (const url of REFERENCES) web.open(ws, url);
      const references = REFERENCES.map((url) => ({ url, title: "Knots", why: "It has order." }));
      return design(ws, {
        curriculum: CURRICULUM,
        manifest: (doc) => doc.set("phases", PARTS),
        files: { "research.json": JSON.stringify({ references }) },
      });
    }
    // Nothing is found for the topic the learner asks for later.
    for (const { id } of topicsIn(ws)) {
      propose(web, ws, id, id === "clove-hitch" ? [] : goodPages(id));
    }
    return [usageEvent(0.1)];
  });
  const git = async (...args: string[]) =>
    (await execa("git", args, { cwd: dir, env, extendEnv: true })).stdout;
  const run = (...args: string[]) =>
    rig(args, { homedir, env, services: { adapter, openWeb: web.env } });
  /** Runs a step, and checks that it leaves a valid course and a clean folder. */
  const step = async (code: number, ...args: string[]) => {
    const result = await run(...args);
    expect(result.code, `rig ${args.join(" ")}: ${result.err}`).toBe(code);
    const valid = await run("validate", "tea");
    expect(valid.code, valid.out).toBe(0);
    expect(await git("status", "--porcelain")).toBe("");
    return result;
  };
  const plan = async () => (await step(0, "plan", "tea")).out;

  await step(0, "new", "tea", "--topic", "Knots", "--git-init");
  const firstPlan = await plan();
  const firstCommit = await git("rev-parse", "HEAD");
  expect(firstPlan).toContain("Proposed: 2 chapters");

  const edited = await step(
    0,
    ...["plan", "edit", "tea", "--remove-topic", "figure-eight", "--order-chapters"],
    ...["hitches,basics", "--remove-page", "overhand=https://two.example.com/overhand"],
    ...["--block-site", "bad.example.net"],
  );
  expect(edited.out).toMatch(/Undo with `rig revert [0-9A-Z]{26}`/);
  const shaped = await plan();
  expect(shaped).not.toContain("figure-eight");
  expect(shaped.indexOf("Hitches")).toBeLessThan(shaped.indexOf("Basics"));

  const revised = await step(1, "revise", "tea", "Add a topic on the clove hitch.");
  expect(revised.err).toContain("The changed plan is saved, but its sources are not complete.");
  expect(await plan()).toContain("The clove hitch: no source");

  const refused = await step(3, "approve", "tea");
  expect(refused.err).toContain('  Hitches: "The clove hitch" (clove-hitch)');
  expect(refused.err).toContain("rig plan edit tea --add-page");
  await step(0, "plan", "edit", "tea", "--add-page", "clove-hitch=https://one.example.org/clove");

  const approved = await step(0, "approve", "tea");
  expect(approved.out).toContain("sites below it:\n  one.example.org\n  two.example.com\n");
  expect(await plan()).toContain("Approved: 2 chapters");
  await step(0, "plan", "edit", "tea", "--order-parts", "l0-all,challenges,l1-all");

  const added = await step(
    0,
    ...["plan", "edit", "tea", "--add-page", "overhand=https://new.example.org/overhand"],
  );
  expect(added.out).toContain("rig approve");
  expect(await plan()).toContain("new.example.org: 1 topic, waiting for approval");
  expect((await step(0, "approve", "tea")).out).toContain("  new.example.org\n");
  expect((await step(0, "approve", "tea")).out).toContain("nothing to approve");

  const trailer = "--format=%(trailers:key=Rig-Job,valueonly,separator=)";
  const jobs = [...new Set((await git("log", trailer, `${firstCommit}..HEAD`)).split("\n"))];
  expect(jobs).toHaveLength(7);
  for (const job of jobs) await step(0, "revert", job);
  expect(await plan()).toBe(firstPlan);
  expect(await git("diff", "--stat", firstCommit, "HEAD")).toBe("");
}, 180_000);
