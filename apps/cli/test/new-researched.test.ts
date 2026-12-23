// @module-tag git
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { coursePlanSchema, parseJobLog } from "@learn-rig/contract";
import { type AgentEventDraft, RESEARCH_BUDGET_USD } from "@learn-rig/runner";
import { execa } from "execa";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { DESIGN_CURRICULUM, design } from "../../../packages/runner/test/helpers/designer.js";
import {
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../../../packages/runner/test/helpers/test-ops.js";
import {
  type FakeWeb,
  fakeWeb,
  goodPages,
  isNotesRun,
  matchNotes,
  propose,
  topicsIn,
} from "../../../packages/runner/test/helpers/web.js";
import { isolatedGitEnv } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

const REFERENCES = ["https://one.example.org/course", "https://two.example.com/contents"];
const TWO_CHAPTERS = `${DESIGN_CURRICULUM}  - id: hitches
    title: Hitches
    nodes:
      - { id: hitches-overview, title: Hitches at a glance, role: overview }
      - { id: hitches-boss, title: Hitches review, role: boss, requires: [hitches-overview] }
`;

interface Behavior {
  /** What the agent does for a chapter instead of finding good pages. */
  readonly chapter?: (ws: Workspace, web: FakeWeb) => AgentEventDraft[] | undefined;
  /** What the agent does with the learner's notes instead of finding that nothing fits. */
  readonly notes?: (ws: Workspace) => AgentEventDraft[];
  readonly outline?: (ws: Workspace) => AgentEventDraft[] | undefined;
}

function setup(behavior: Behavior = {}) {
  const homedir = tempDir("learn-rig-home-");
  const env = isolatedGitEnv();
  const web = fakeWeb();
  const adapter = workspaceAgent((ws) => {
    if (existsSync(join(ws.dir, "interview.json"))) {
      const special = behavior.outline?.(ws);
      if (special !== undefined) return special;
      for (const url of REFERENCES) web.open(ws, url);
      const research = {
        leftOut: [{ title: "Splicing", why: "The goal does not need it." }],
        references: REFERENCES.map((url) => ({ url, title: "Knots", why: "It orders the knots." })),
        questions: ["Rope or cord?"],
      };
      return design(ws, {
        curriculum: TWO_CHAPTERS,
        files: { "research.json": JSON.stringify(research) },
      });
    }
    if (isNotesRun(ws)) return (behavior.notes ?? matchNotes)(ws);
    const special = behavior.chapter?.(ws, web);
    if (special !== undefined) return special;
    for (const { id } of topicsIn(ws)) propose(web, ws, id, goodPages(id));
    return [usageEvent(0.1)];
  });
  const dir = join(homedir, "learn-rig", "rigs", "tea");
  const run = (args: readonly string[] = [], signal?: AbortSignal) =>
    rig(["new", "tea", "--topic", "Brewing tea", "--git-init", ...args], {
      homedir,
      env,
      services: { adapter, openWeb: web.env },
      ...(signal === undefined ? {} : { signal }),
    });
  const git = async (...args: string[]) =>
    (await execa("git", args, { cwd: dir, env, extendEnv: true })).stdout;
  const logs = () => {
    const jobs = join(homedir, "learn-rig", "jobs");
    return readdirSync(jobs)
      .filter((name) => name.endsWith(".jsonl"))
      .sort()
      .map((name) => parseJobLog(readFileSync(join(jobs, name), "utf8")).events);
  };
  return { homedir, env, web, adapter, dir, run, git, logs };
}
const isHitches = (ws: Workspace) => ws.read("topics.json").includes('"title": "Hitches"');

describe("rig new with research", { timeout: 60_000 }, () => {
  it("writes the outline, finds sources for each chapter and prints the plan", async () => {
    const s = setup();
    const result = await s.run();
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect((await s.git("log", "--format=%s")).split("\n").sort()).toEqual([
      "rig new: tea",
      "rig research: sources for basics",
      "rig research: sources for hitches",
    ]);
    const manifest = parse(readFileSync(join(s.dir, "rig.yaml"), "utf8"));
    expect(manifest).toMatchObject({
      contract: "^1.3.0",
      citations: "required",
      sourcePolicy: { web: { domains: [], search: false } },
    });
    const valid = await rig(["validate", s.dir], { homedir: s.homedir, env: s.env });
    expect(valid.out).toContain("valid");
    expect(valid.code).toBe(0);

    expect(result.out).toContain("Your answers may appear in web searches.");
    expect(result.out).toContain("Proposed: 2 chapters");
    expect(result.out).toContain("Question for you: Rope or cord?");
    expect(result.out).toContain("* Page /overhand [one.example.org] Updated March 2025");
    expect(result.out).toContain("Splicing: The goal does not need it.");
    expect(result.out).toContain("two.example.com: 4 topics, waiting for approval");
    expect(result.out).toContain('rig revise tea "<note>"');

    // One parent, two children, and none of the answers in a start event.
    const starts = s.logs().map((events) => events[0]);
    const parent = starts.find((event) => event?.type === "job_start" && !event.parent);
    expect(starts).toHaveLength(3);
    expect(
      starts.filter((event) => event?.type === "job_start" && event.parent === parent?.jobId),
    ).toHaveLength(2);
    expect(JSON.stringify(starts)).not.toContain("Brewing tea");
  });

  it("matches the learner's notes last, in a run of their own without web access", async () => {
    const s = setup({ notes: (ws) => matchNotes(ws, ["overhand"]) });
    const notes = tempDir("learn-rig-notes-");
    writeFileSync(join(notes, "week-1.md"), "PRIVATE-NOTE-TEXT about knots.\n");
    const result = await s.run(["--local", `my-notes=${notes}`, "--yes", "--json"]);
    expect(result.code).toBe(0);
    const { jobs, plan } = JSON.parse(result.out);
    expect(jobs).toMatchObject([{ op: "new" }, { op: "research" }, { op: "research", commits: 1 }]);
    const topics = coursePlanSchema.parse(plan).chapters.flatMap((chapter) => chapter.topics);
    const types = topics.find(({ id }) => id === "overhand")?.sources.map(({ via }) => via.type);
    expect(types).toEqual(["web", "web", "local"]);

    // Every run has the web or the notes, never both, and the log holds no note text.
    const runs = s.adapter.calls.map(({ profile }) => profile);
    expect(runs.map(({ web }) => web.open)).toEqual([true, true, true, false, false]);
    for (const { web, localSources } of runs) {
      expect(web.open).toBe(localSources.length === 0);
      expect(web.search).toBe(web.open);
      expect(web.fetchDomains).toEqual([]);
    }
    expect(JSON.stringify(s.logs())).not.toContain("PRIVATE-NOTE-TEXT");
    const shown = await rig(["plan", "tea"], { homedir: s.homedir, env: s.env });
    expect(shown.out).toContain("Week one");
  });

  it("is undone from the newest step back, never the outline first", async () => {
    const s = setup({ notes: (ws) => matchNotes(ws, ["overhand"]) });
    const notes = tempDir("learn-rig-notes-");
    writeFileSync(join(notes, "week-1.md"), "About knots.\n");
    const made = await s.run(["--local", `my-notes=${notes}`, "--yes", "--json"]);
    const { jobs } = JSON.parse(made.out) as { jobs: { jobId: string }[] };
    const [outline, sources, matched] = jobs.map(({ jobId }) => jobId) as [string, string, string];
    const at = { homedir: s.homedir, env: s.env };
    const early = await rig(["revert", outline], at);
    expect(early.code).toBe(3);
    expect(early.err).toContain(`  rig revert ${matched}\n  rig revert ${sources}`);
    for (const job of [matched, sources]) {
      expect((await rig(["revert", job], at)).code).toBe(0);
      expect((await rig(["validate", s.dir], at)).code).toBe(0);
    }
    const last = await rig(["revert", outline], at);
    expect(last.err).toBe("");
    expect(last.code).toBe(0);
    expect(existsSync(join(s.dir, "rig.yaml"))).toBe(false);
    expect(existsSync(join(s.dir, "nodes"))).toBe(false);
  });

  it("notes that can't be matched leave the course, and name the chapter", async () => {
    const s = setup({
      notes: (ws) => {
        if (isHitches(ws))
          return [{ type: "error", code: "agent_failed", message: "it broke", retryable: false }];
        return matchNotes(ws);
      },
    });
    const notes = tempDir("learn-rig-notes-");
    const result = await s.run(["--local", `my-notes=${notes}`, "--yes"]);
    expect(result.code).toBe(1);
    expect(result.out).toContain("Created the course at");
    expect(result.err).toContain("Your own notes were not matched for: Hitches.");
    expect(result.err).toContain("rig research tea --track hitches");
  });

  it("a change to the plan keeps the sources of a renamed topic", async () => {
    const s = setup();
    expect((await s.run()).code).toBe(0);
    const curriculum = TWO_CHAPTERS.replace("id: overhand", "id: stopper-knot")
      .replace(/ {6}- id: figure-eight\n[\s\S]*?requires: \[overhand\]\n/, "")
      .replace(
        "      - { id: hitches-boss",
        "      - { id: clove-hitch, title: The clove hitch, summary: Around a post. }\n      - { id: hitches-boss",
      );
    const adapter = workspaceAgent((ws) => {
      ws.write("curriculum.yaml", curriculum);
      ws.write("renames.json", '[{ "from": "overhand", "to": "stopper-knot" }]');
      return [usageEvent(0.1)];
    });
    const at = { homedir: s.homedir, env: s.env };
    const revised = await rig(["revise", "tea", "Other knots.", "--no-research"], {
      ...at,
      services: { adapter },
    });
    expect(revised.err).toBe("");
    expect(revised.code).toBe(0);
    expect(revised.out).toContain("Removed with its saved sources: The figure-eight knot");
    expect(revised.out).toContain("1 new topic has no sources yet. Run `rig research tea`.");
    expect((await rig(["validate", s.dir], at)).code).toBe(0);
    const plan = await rig(["plan", "tea"], at);
    expect(plan.out).toContain("* Page /overhand [one.example.org] Updated March 2025");
    expect(plan.out).toContain("The clove hitch: no source");
    expect(plan.out).not.toContain("figure-eight");
  });

  it("--json prints the parent, its jobs and the plan", async () => {
    const json = JSON.parse((await setup().run(["--json"])).out);
    expect(json).toMatchObject({
      op: "new",
      status: "succeeded",
      exitCode: 0,
      rig: { id: "tea" },
      jobs: [
        { op: "new", commits: 1 },
        { op: "research", commits: 2 },
      ],
    });
    expect(coursePlanSchema.parse(json.plan)).toMatchObject({ researched: true });
  });

  it("a failed outline leaves nothing behind", async () => {
    const s = setup({ outline: () => [usageEvent(0.1)] });
    const result = await s.run();
    expect(result.code).toBe(1);
    expect(existsSync(s.dir)).toBe(false);
    expect(s.adapter.calls.every((spec) => spec.op === "new")).toBe(true);
  });

  it("a failed chapter keeps the rest, and says how to try again", async () => {
    const s = setup({
      chapter: (ws, web) => {
        if (!isHitches(ws)) return undefined;
        propose(web, ws, "hitches-overview", []);
        return [usageEvent(0.1)];
      },
    });
    const result = await s.run();
    expect(result.code).toBe(1);
    expect(result.out).toContain("Hitches at a glance: no source");
    expect(result.err).toContain("These chapters have no new sources: Hitches.");
    expect(result.err).toContain("run rig research tea");
    expect(await s.git("rev-list", "--count", "HEAD")).toBe("2");
    const again = await rig(["research", "tea"], {
      homedir: s.homedir,
      env: s.env,
      services: {
        openWeb: s.web.env,
        adapter: workspaceAgent((ws) => {
          for (const { id } of topicsIn(ws)) propose(s.web, ws, id, goodPages(id));
          return [usageEvent(0.1)];
        }),
      },
    });
    expect(again.code).toBe(0);
  });

  it("short topics are a success, and come first in the plan", async () => {
    const s = setup({
      chapter: (ws, web) => {
        for (const { id } of topicsIn(ws)) {
          propose(web, ws, id, id === "overhand" ? goodPages(id).slice(1) : goodPages(id));
        }
        return [usageEvent(0.1)];
      },
    });
    const result = await s.run();
    expect(result.code).toBe(0);
    expect(result.out).toContain("The overhand knot: only one source");
  });

  it("a usage limit keeps what passed, and says when it resets", async () => {
    const s = setup({
      chapter: (ws, web) => {
        propose(web, ws, topicsIn(ws)[0]?.id ?? "", goodPages("first"));
        return [
          {
            type: "error",
            code: "usage_limited",
            message: "limit",
            retryable: false,
            resetsAt: "2026-12-24T01:00:00Z",
          },
        ];
      },
    });
    const result = await s.run();
    expect(result.code).toBe(1);
    expect(result.err).toContain("It resets at 2026-12-24T01:00:00Z");
    expect(result.err).toContain("run rig research tea");
    expect(existsSync(join(s.dir, "nodes"))).toBe(true);
  });

  it("the user's stop after the outline keeps the course", async () => {
    const controller = new AbortController();
    const s = setup({
      chapter: () => {
        controller.abort();
        return [usageEvent(0.1)];
      },
    });
    const result = await s.run([], controller.signal);
    expect(result.code).toBe(1);
    expect(existsSync(join(s.dir, "curriculum.yaml"))).toBe(true);
    expect(await s.git("status", "--porcelain")).toBe("");
    expect(result.err).toContain("rig research tea");
  });

  it("avoided sites reach the course and later research", async () => {
    const s = setup({
      chapter: (ws, web) => {
        for (const { id } of topicsIn(ws)) {
          propose(web, ws, id, [...goodPages(id), "https://sub.bad.example.net/page"]);
        }
        return [usageEvent(0.1)];
      },
    });
    const result = await s.run(["--avoid", "bad.example.net"]);
    expect(result.code).toBe(0);
    expect(parse(readFileSync(join(s.dir, "research.yaml"), "utf8")).avoid).toEqual([
      "bad.example.net",
    ]);
    expect(s.web.checked.join()).not.toContain("bad.example.net");
    expect(JSON.stringify(s.logs())).toContain('"code":"avoided_site"');
  });

  it("--dry-run describes the outline run and what follows, and creates nothing", async () => {
    const s = setup();
    const notes = tempDir("learn-rig-notes-");
    const result = await s.run(["--dry-run", "--local", `notes=${notes}`, "--yes"]);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("your own notes: notes");
    expect(result.out).toContain("find sources on the web for each chapter");
    expect(result.out).toContain("match your own notes to the topics, without any web access");
    expect(existsSync(s.dir)).toBe(false);
    expect(s.adapter.calls).toHaveLength(0);
  });

  it("the budget per chapter in the dry run and the guide is the default one", async () => {
    const result = await setup().run(["--dry-run"]);
    expect(result.out).toContain(`up to $${RESEARCH_BUDGET_USD.toFixed(2)} for each`);
    const guide = fileURLToPath(new URL("../../../docs/usage.md", import.meta.url));
    const row = readFileSync(guide, "utf8")
      .split("\n")
      .find((line) => line.startsWith("| `--max-budget-usd <usd>` | Spending limit per task"));
    expect(row).toContain(
      `defaults to $${RESEARCH_BUDGET_USD} for \`new\`, \`revise\` and \`research\``,
    );
  });

  it.each(["--search", "--no-search"])("%s changes nothing, and says so", async (flag) => {
    const s = setup();
    const result = await s.run([flag]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("--search and --no-search change nothing here");
    const manifest = parse(readFileSync(join(s.dir, "rig.yaml"), "utf8"));
    expect(manifest.sourcePolicy.web.search).toBe(false);
  });

  it("says nothing about --search when neither flag was given", async () => {
    const result = await setup().run(["--dry-run"]);
    expect(result.out).not.toContain("--no-search");
  });

  it("--avoid needs research", async () => {
    const result = await setup().run(["--no-research", "--avoid", "bad.example.net"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("--avoid needs research");
  });
});
