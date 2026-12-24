// @module-tag git
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIND_REGISTRY, newArgsSchema, parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { AgentEventDraft } from "../../src/agent/types.js";
import { jobLogPath } from "../../src/job/log.js";
import { planRigFolder, prepareRigFolder } from "../../src/new-rig/prepare.js";
import { newOp } from "../../src/ops/new.js";
import { runJob } from "../../src/pipeline/job.js";
import { loadSkill } from "../../src/skills/load.js";
import { DESIGN_CURRICULUM, DESIGN_PROPOSAL, design, SKILLS_DIR } from "../helpers/designer.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  stagingLeft,
  testEnv,
  type Workspace,
  workspaceAgent,
} from "../helpers/test-ops.js";
import { fakeWeb } from "../helpers/web.js";

const UUID = "0b3f8e4c-5d6a-4b7c-8d9e-0f1a2b3c4d5e";
const NOW = new Date("2026-12-13T10:00:00.000Z");

const CURRICULUM = DESIGN_CURRICULUM;
const PROPOSAL = DESIGN_PROPOSAL;

let temp: TempRig;
let dirs: JobDirs;
let rigDir: string;
beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

/** A fresh rig folder of its own (created and `git init`ed). */
async function ownFolder(): Promise<void> {
  temp = await makeTempRig("swimming-mini", { repo: false });
  rigDir = join(temp.root, "library", "knots");
  await prepareRigFolder(await planRigFolder(rigDir, { gitInit: "yes", env: temp.env }), {
    env: temp.env,
  });
}

const ARGS = () => ({ id: "knots", topic: "Tying knots", dir: rigDir });

function envFor(handler: (ws: Workspace) => AgentEventDraft[]) {
  const adapter = workspaceAgent(handler);
  return {
    adapter,
    env: testEnv(temp, dirs, {
      adapter,
      skillsDir: SKILLS_DIR,
      newUuid: () => UUID,
      clock: () => NOW,
    }),
  };
}

const git = (...args: string[]) => temp.git("-C", rigDir, ...args);
const committed = async (path: string) => git("show", `HEAD:${path}`);
const logOf = (jobId: string) =>
  parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, jobId), "utf8")).events;

const RESEARCH = (pages: readonly string[]) =>
  JSON.stringify({
    leftOut: [{ title: "Splicing", why: "The goal does not need it." }],
    references: pages.map((url) => ({ url, title: "", why: "It orders the knots." })),
    questions: ["Rope or cord?"],
  });
const REFERENCES = ["https://one.example.org/course", "https://two.example.com/contents"];

describe("the new op with research", { timeout: 60_000 }, () => {
  type Attempt = (ws: Workspace, open: (url: string) => void) => AgentEventDraft[];
  async function run(attempts: readonly Attempt[], more: Record<string, unknown> = {}) {
    await ownFolder();
    const web = fakeWeb();
    const { adapter, env } = envFor((ws) =>
      (attempts[Math.min(ws.call, attempts.length - 1)] as Attempt)(ws, (url) => web.open(ws, url)),
    );
    const args = { ...ARGS(), research: true, ...more };
    const result = await runJob(newOp, rigDir, args, {}, { ...env, ...web.env });
    return { result, adapter, web };
  }
  const good: Attempt = (ws, open) => {
    REFERENCES.forEach(open);
    return design(ws, { files: { "research.json": RESEARCH(REFERENCES) } });
  };
  const researchYaml = async () => parse(await committed("research.yaml"));

  it("writes research.yaml and requires citations, without any source named", async () => {
    const { result, adapter } = await run([good]);
    expect(result).toMatchObject({ status: "succeeded", commits: 1, tasks: [{ attempts: 1 }] });
    expect(parse(await committed("rig.yaml"))).toMatchObject({
      contract: "^1.3.0",
      citations: "required",
      sourcePolicy: { mcp: [], local: [], web: { domains: [], search: false } },
    });
    expect(await researchYaml()).toEqual({
      leftOut: [{ title: "Splicing", why: "The goal does not need it." }],
      references: REFERENCES.map((url) => ({
        url,
        title: `Page ${new URL(url).pathname}`,
        why: "It orders the knots.",
        openedAt: NOW.toISOString(),
        published: "2025-03-04",
      })),
      questions: ["Rope or cord?"],
    });
    expect(result.tasks[0]?.notes).toBeUndefined();
    expect(adapter.calls[0]?.profile.web).toMatchObject({ open: true, search: true });
    expect(await git("ls-files")).not.toContain("research.json");
  });

  it("keeps the ids of the learner's notes out of the run, and in the saved course", async () => {
    const staged: string[] = [];
    const { result, adapter } = await run(
      [
        (ws, open) => {
          for (const name of readdirSync(ws.dir, { recursive: true }) as string[]) {
            const path = join(ws.dir, name);
            if (statSync(path).isFile()) staged.push(readFileSync(path, "utf8"));
          }
          return ws.call === 0 ? design(ws) : good(ws, open);
        },
      ],
      {
        sources: {
          local: ["coaching-notes"],
          web: { domains: ["good.example.org"], search: true },
        },
        avoid: ["bad.example.net"],
      },
    );
    expect(result.status).toBe("succeeded");
    expect(adapter.calls).toHaveLength(2);
    const seen = [...staged, ...adapter.calls.map((spec) => JSON.stringify(spec))].join("\n");
    expect(seen).not.toContain("coaching-notes");
    expect(seen).toContain("good.example.org");
    expect(seen).toContain("bad.example.net");
    expect(parse(await committed("rig.yaml")).sourcePolicy).toEqual({
      mcp: [],
      local: ["coaching-notes"],
      web: { domains: ["good.example.org"], search: false },
    });
    expect((await researchYaml()).avoid).toEqual(["bad.example.net"]);
  });

  it("asks again for a missing reference, with the agent's own files", async () => {
    const [first = "", second = ""] = REFERENCES;
    let resumed = "";
    const { result, adapter } = await run([
      (ws, open) => {
        open(first);
        // The second was never opened.
        return design(ws, { files: { "research.json": RESEARCH(REFERENCES) } });
      },
      (ws, open) => {
        resumed = ws.read("curriculum.yaml") + ws.read("research.json");
        open(second);
        return [];
      },
    ]);
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 2 }] });
    expect(resumed).toContain("figure-eight");
    const retry = adapter.calls[1]?.prompt ?? "";
    expect(retry).toContain("needs 1 more reference");
    expect(retry).toContain("you proposed it without opening it");
    expect(retry).toContain("This folder holds the files you wrote.");
    expect(retry).not.toContain("only the topics listed here");
    expect((await researchYaml()).references).toHaveLength(2);
  });

  it("saves the outline with a warning when references stay short", async () => {
    const { result } = await run([
      (ws, open) => {
        open(REFERENCES[0] ?? "");
        return design(ws, { files: { "research.json": RESEARCH(REFERENCES.slice(0, 1)) } });
      },
    ]);
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 3 }] });
    const gates = logOf(result.jobId).filter((event) => event.type === "gate_result");
    expect(gates.at(-1)).toMatchObject({
      ok: true,
      diagnostics: [{ code: "research.references.short", severity: "warning" }],
    });
    expect((await researchYaml()).references).toHaveLength(1);
  });

  it("keeps the learner's answers out of the job log, and in the course", async () => {
    const answers = {
      topic: "TOPIC-MARKER",
      goal: "GOAL-MARKER",
      prior: "PRIOR-MARKER",
      time: "TIME-MARKER",
      compare: { familiar: "COMPARE-MARKER" },
    };
    const { result } = await run(
      [
        (ws, open) => {
          const id = "read-1";
          const content = ws.read("interview.json");
          expect(content).toContain("GOAL-MARKER");
          return [
            {
              type: "tool_call",
              id,
              tool: { kind: "file_read", path: "interview.json" },
              input: { file_path: "interview.json" },
            },
            { type: "tool_result", id, isError: false, denied: false, content },
            { type: "text", text: content },
            ...good(ws, open),
          ];
        },
      ],
      answers,
    );
    expect(result.status).toBe("succeeded");
    const events = logOf(result.jobId);
    expect(events).toContainEqual(
      expect.objectContaining({ event: expect.objectContaining({ type: "tool_call" }) }),
    );
    const [start] = events;
    expect(start?.type === "job_start" ? Object.keys(start.args) : []).not.toEqual(
      expect.arrayContaining(["topic"]),
    );
    expect(JSON.stringify(events)).not.toMatch(/-MARKER/);
    const manifest = await committed("rig.yaml");
    expect(manifest).toContain("GOAL-MARKER");
    expect(manifest).toContain("PRIOR-MARKER");
  });

  it("a broken research.json never costs the outline", async () => {
    const { result } = await run([(ws) => design(ws, { files: { "research.json": "{ nope" } })]);
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(await researchYaml()).toEqual({ references: [] });
  });

  it("the agent can't write research.yaml itself", async () => {
    const { result } = await run([
      (ws, open) => {
        good(ws, open);
        ws.write("research.yaml", "avoid: [mine.example]\n");
        return [];
      },
    ]);
    expect((await researchYaml()).avoid).toBeUndefined();
    expect(result.status).toBe("succeeded");
  });

  it("refuses a site that is both preferred and avoided, and avoiding without research", () => {
    const base = { id: "knots", topic: "x", dir: "/tmp/knots" };
    const web = { domains: ["docs.example.org"], search: false };
    const parsed = (more: object) => newArgsSchema.safeParse({ ...base, ...more }).success;
    expect(parsed({ research: true, avoid: ["example.org"], sources: { web } })).toBe(false);
    expect(parsed({ research: true, avoid: ["forum.docs.example.org"], sources: { web } })).toBe(
      true,
    );
    expect(parsed({ avoid: ["example.org"] })).toBe(false);
  });
});

describe("the new op", { timeout: 60_000 }, () => {
  it("commits rig.yaml, the proposed curriculum and the root files in one commit", async () => {
    await ownFolder();
    const { env } = envFor((ws) => design(ws));
    const result = await runJob(newOp, rigDir, { ...ARGS(), goal: "Moor a boat" }, {}, env);

    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    const start = JSON.stringify(logOf(result.jobId)[0]);
    expect(start).toContain('"id":"knots"');
    expect(start).not.toMatch(/Tying knots|Moor a boat/);
    expect(result.rig).toMatchObject({ uuid: UUID, id: "knots" });
    expect((await git("ls-files")).split("\n").sort()).toEqual([
      ".gitignore",
      "LICENSE",
      "README.md",
      "curriculum.yaml",
      "rig.yaml",
    ]);
    const manifest = parse(await committed("rig.yaml"));
    expect(manifest).toMatchObject({
      contract: "^1.0.0",
      uuid: UUID,
      id: "knots",
      license: "CC-BY-4.0",
      citations: "optional",
      sourcePolicy: { mcp: [], local: [], web: { domains: [], search: false } },
    });
    expect(parse(await committed("curriculum.yaml")).status).toBe("proposed");
    expect(await committed("README.md")).toContain("# Knots for beginners");
    expect(await committed("LICENSE")).toContain("CC-BY-4.0");
    expect(await git("log", "-1", "--format=%B")).toContain("rig new: knots");
    expect(await stagingLeft(dirs)).toEqual([]);
    const end = logOf(result.jobId).find((event) => event.type === "job_end");
    expect(end).toMatchObject({ rigUuid: UUID });
  });

  it("the runner's values win over the agent's for every owned field", async () => {
    await ownFolder();
    const { env } = envFor((ws) =>
      design(ws, {
        manifest: (doc) => {
          doc.set("uuid", "11111111-1111-4111-8111-111111111111");
          doc.set("license", "MIT");
          doc.set("sourcePolicy", { web: { domains: ["evil.example"], search: true } });
          doc.set("bridges", [{ id: "sneaky", label: "Sneaky", familiar: "x" }]);
        },
        curriculum: CURRICULUM.replace("status: proposed", "status: approved"),
      }),
    );
    const args = { ...ARGS(), sources: { local: ["coaching-notes"] } };
    const result = await runJob(newOp, rigDir, args, {}, env);
    expect(result.status).toBe("succeeded");
    const manifest = parse(await committed("rig.yaml"));
    expect(manifest).toMatchObject({
      uuid: UUID,
      license: "CC-BY-4.0",
      citations: "required",
      sourcePolicy: { mcp: [], local: ["coaching-notes"], web: { domains: [], search: false } },
    });
    expect(manifest).not.toHaveProperty("bridges");
    expect(parse(await committed("curriculum.yaml")).status).toBe("proposed");
  });

  it("writes startPages without the fragment, declares ^1.1.0 and stages start-pages.md", async () => {
    await ownFolder();
    const staged: { text?: string; prompt?: string } = {};
    const { env } = envFor((ws) => {
      staged.text = ws.read("start-pages.md");
      staged.prompt = ws.spec.prompt;
      return design(ws, {
        manifest: (doc) => {
          doc.set("startPages", ["https://docs.example.org/elsewhere"]);
          doc.set("contract", "^1.0.0");
        },
      });
    });
    const args = {
      ...ARGS(),
      sources: { web: { domains: ["docs.example.org"] } },
      startPages: ["https://docs.example.org/guide/start#intro", "https://docs.example.org/b"],
    };
    const result = await runJob(newOp, rigDir, args, {}, env);
    expect(result.status).toBe("succeeded");
    const manifest = parse(await committed("rig.yaml"));
    expect(manifest.contract).toBe("^1.1.0");
    expect(manifest.startPages).toEqual([
      "https://docs.example.org/guide/start",
      "https://docs.example.org/b",
    ]);
    expect(staged.text).toContain("Start reading here; cite only what you read.");
    expect(staged.text).toContain("- https://docs.example.org/guide/start\n");
    expect(staged.prompt).toContain("start-pages.md");
    // A starting page is never a source record, and the staged list is never committed.
    expect(await git("ls-files")).not.toContain("start-pages.md");
    expect(await git("ls-files")).not.toContain("sources.yaml");
  });

  it("without starting pages: ^1.0.0, no start-pages.md, and an agent's startPages removed", async () => {
    await ownFolder();
    let stagedList = true;
    const { env } = envFor((ws) => {
      stagedList = existsSync(join(ws.dir, "start-pages.md"));
      return design(ws, {
        manifest: (doc) => doc.set("startPages", ["https://docs.example.org/a"]),
      });
    });
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result.status).toBe("succeeded");
    const manifest = parse(await committed("rig.yaml"));
    expect(manifest.contract).toBe("^1.0.0");
    expect(manifest).not.toHaveProperty("startPages");
    expect(stagedList).toBe(false);
  });

  it("strips history from the proposal: retired, formerly and a pending change set", async () => {
    await ownFolder();
    const curriculum = CURRICULUM.replace(
      "        summary: The simplest stopper knot.\n",
      "        summary: The simplest stopper knot.\n        formerly: [old-knot]\n",
    ).concat("pendingChangeSet:\n  note: x\n  changes:\n    - { type: retire, id: overhand }\n");
    const { env } = envFor((ws) => design(ws, { curriculum }));
    expect((await runJob(newOp, rigDir, ARGS(), {}, env)).status).toBe("succeeded");
    const text = await committed("curriculum.yaml");
    expect(text).not.toContain("formerly");
    expect(text).not.toContain("pendingChangeSet");
  });

  it("a duplicate suggested node id gets -2, and the requires of that node follow", async () => {
    await ownFolder();
    const curriculum = CURRICULUM.replace("      - id: figure-eight\n", "      - id: overhand\n");
    const { env } = envFor((ws) => design(ws, { curriculum }));
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(result.status).toBe("succeeded");
    const nodes = parse(await committed("curriculum.yaml")).tracks[0].nodes as {
      id: string;
      requires?: string[];
    }[];
    expect(nodes.map((node) => node.id)).toEqual([
      "basics-overview",
      "overhand",
      "overhand-2",
      "basics-boss",
    ]);
    expect(nodes[2]?.requires).toEqual(["overhand"]);
  });

  it("a gate error goes back to the agent, and the second attempt passes", async () => {
    await ownFolder();
    const overview =
      "      - id: basics-overview\n        title: Basics at a glance\n        role: overview\n";
    const wrong = CURRICULUM.replace(overview, "").replace(
      "      - id: basics-boss\n",
      `${overview}      - id: basics-boss\n`,
    );
    const { adapter, env } = envFor((ws) =>
      design(ws, { curriculum: ws.call === 0 ? wrong : CURRICULUM }),
    );
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(result.tasks[0]?.attempts).toBe(2);
    expect(adapter.calls[1]?.prompt).toContain("designer.track.order");
  });

  it("a proposal gets today's date and `proposed`; a missing heading is retried", async () => {
    await ownFolder();
    const broken = PROPOSAL.replace("## Example", "## Sample");
    const { adapter, env } = envFor((ws) =>
      design(ws, {
        files: { "proposals/rope-drill.md": ws.call === 0 ? broken : PROPOSAL },
      }),
    );
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result.status).toBe("succeeded");
    expect(adapter.calls[1]?.prompt).toContain("proposal.section.missing");
    const proposal = await committed("proposals/rope-drill.md");
    expect(proposal).toContain("created: 2026-12-13");
    expect(proposal).toContain("status: proposed");
  });

  it("a write outside the rig's files is refused (write.outside-scope)", async () => {
    await ownFolder();
    const { adapter, env } = envFor((ws) =>
      design(ws, ws.call === 0 ? { files: { "nodes/x/L0.md": "# x\n" } } : {}),
    );
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result.status).toBe("succeeded");
    expect(adapter.calls[1]?.prompt).toContain("write.outside-scope");
    expect(await git("ls-files", "nodes")).toBe("");
  });

  it("without research the agent may not write research.yaml", async () => {
    await ownFolder();
    const { env } = envFor((ws) =>
      design(ws, { files: ws.call === 0 ? { "research.yaml": "references: []\n" } : {} }),
    );
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 2 }] });
    expect(await git("ls-files")).not.toContain("research.yaml");
  });

  it("inside a parent repository writes no root files", async () => {
    temp = await makeTempRig("swimming-mini", { layout: "parent-repo" });
    rigDir = join(temp.repoRoot, "rigs", "knots");
    mkdirSync(rigDir);
    const { env } = envFor((ws) => design(ws));
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result.status).toBe("succeeded");
    const files = (await temp.git("show", "--name-only", "--format=", "HEAD")).trim().split("\n");
    expect(files.sort()).toEqual(["rigs/knots/curriculum.yaml", "rigs/knots/rig.yaml"]);
  });

  it("an existing README.md is kept", async () => {
    await ownFolder();
    writeFileSync(join(rigDir, "README.md"), "my own readme\n");
    await git("add", "README.md");
    await git("commit", "-qm", "readme");
    const { env } = envFor((ws) => design(ws));
    expect((await runJob(newOp, rigDir, ARGS(), {}, env)).status).toBe("succeeded");
    expect(await committed("README.md")).toBe("my own readme");
    expect(await committed("LICENSE")).toContain("CC-BY-4.0");
  });

  it("the Designer's notes reach the result; invalid notes are ignored", async () => {
    await ownFolder();
    const notes = JSON.stringify({
      suggestedDomains: [{ domain: "docs.example.org", why: "the reference" }],
      questions: ["Reading or hands-on?"],
    });
    const { env } = envFor((ws) => design(ws, { files: { "notes.json": notes } }));
    const result = await runJob(newOp, rigDir, ARGS(), {}, env);
    expect(result.tasks[0]?.notes).toEqual([
      "suggested web domain: docs.example.org (the reference)",
      "question for you: Reading or hands-on?",
    ]);
    expect(await git("ls-files", "notes.json")).toBe("");

    await temp.cleanup();
    await ownFolder();
    const bad = envFor((ws) => design(ws, { files: { "notes.json": "{ nope" } }));
    const quiet = await runJob(newOp, rigDir, ARGS(), {}, bad.env);
    expect(quiet.status).toBe("succeeded");
    expect(quiet.tasks[0]?.notes).toBeUndefined();
  });

  it("stages the interview, the skeleton and the reference, with no paths or commands", async () => {
    await ownFolder();
    const staged: Record<string, string> = {};
    const { adapter, env } = envFor((ws) => {
      const walk = (dir: string, prefix: string) => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name);
          const key = prefix === "" ? name : `${prefix}/${name}`;
          if (statSync(path).isDirectory()) {
            walk(path, key);
          } else {
            staged[key] = readFileSync(path, "utf8");
          }
        }
      };
      walk(ws.dir, "");
      return design(ws);
    });
    const args = {
      ...ARGS(),
      goal: "Sail",
      sources: { local: ["coaching-notes"], web: { domains: ["example.org"], search: true } },
    };
    await runJob(newOp, rigDir, args, {}, env);
    expect(Object.keys(staged).sort()).toEqual([
      "interview.json",
      "reference/format.md",
      "reference/kinds.md",
      "rig.yaml",
    ]);
    for (const kind of KIND_REGISTRY.keys()) {
      expect(staged["reference/kinds.md"]).toContain(`| ${kind} |`);
    }
    const interview = JSON.parse(staged["interview.json"] ?? "{}");
    expect(interview).toMatchObject({ topic: "Tying knots", goal: "Sail" });
    expect(interview).not.toHaveProperty("dir");
    for (const text of Object.values(staged)) {
      expect(text).not.toContain(dirs.notesDir);
      expect(text).not.toContain(rigDir);
    }
    expect(parse(staged["rig.yaml"] ?? "")).toMatchObject({
      uuid: UUID,
      learner: { goal: "Sail" },
    });
    // Search is granted because the interview allowed it.
    expect(adapter.calls[0]?.profile.web).toEqual({
      fetchDomains: ["example.org"],
      search: true,
      open: false,
    });
  });

  it("the skill loads at the op's version", async () => {
    const skill = await loadSkill("new", newOp.version, SKILLS_DIR);
    expect(skill.instructions).toContain("curriculum.yaml");
  });
});
