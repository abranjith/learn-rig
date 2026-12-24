// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  loadRig,
  parseJobLog,
  type ResearchArgs,
  type Rig,
  shortTopics,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader, type SourceRegistry } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentAdapter } from "../../src/agent/adapter.js";
import { agreedNames } from "../../src/designer/open-web.js";
import { RESEARCH_BUDGET_USD, researchOp } from "../../src/ops/research.js";
import { PipelineError } from "../../src/pipeline/context.js";
import { runJob } from "../../src/pipeline/job.js";
import { loadSkill, SKILLS_DIR } from "../../src/skills/load.js";
import { hostsInLog } from "../helpers/audit.js";
import { makeTempRig, type PaperRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  snapshot,
  testEnv,
  usageEvent,
  type Workspace,
} from "../helpers/test-ops.js";
import {
  type FakeWeb,
  fakeWeb,
  goodPages,
  nameIn,
  propose,
  researchAgent,
  type StagedTopic,
  topicsIn,
  writeIn,
} from "../helpers/web.js";

const REGISTRY: SourceRegistry = {
  "aws-docs": {
    type: "mcp",
    readTools: [],
    addedAt: "2026-12-12T00:00:00.000Z",
    server: { id: "aws-docs", transport: "stdio", command: "unused", args: [], env: {} },
  },
};

let temp: TempRig;
let dirs: JobDirs;
let web: FakeWeb;
beforeEach(async () => {
  dirs = await makeJobDirs();
  web = fakeWeb();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

async function use(name: PaperRig, edit: (dir: string) => void = () => {}) {
  temp = await makeTempRig(name);
  edit(temp.rigDir);
  if ((await temp.git("status", "--porcelain")) !== "") {
    await temp.git("commit", "-qam", "prepare");
  }
}
const change = (dir: string, file: string, from: string, to: string) => {
  const path = join(dir, file);
  const text = readFileSync(path, "utf8");
  expect(text).toContain(from);
  writeFileSync(path, text.replace(from, to));
};
const raise = (dir: string) => change(dir, "rig.yaml", "contract: ^1.0.0", "contract: ^1.3.0");

/** What the learner agreed to share, for a search in a course with private sources. */
const agreed = async (args: Partial<ResearchArgs>) =>
  args.mode === "notes" || "shareNames" in args
    ? {}
    : agreedNames(
        await rig(),
        { for: "sources", pending: args.pending, chapters: args.tracks },
        args.keepPrivate,
      );
const run = async (adapter: AgentAdapter, args: Partial<ResearchArgs> = {}) =>
  runJob(
    researchOp,
    temp.rigDir,
    { ...args, ...(await agreed(args)) },
    {},
    testEnv(temp, dirs, {
      adapter,
      skillsDir: SKILLS_DIR,
      ...web.env,
      ...(temp.rigDir.includes("aws-mini") ? { registry: REGISTRY } : {}),
    }),
  );
async function rig(): Promise<Rig> {
  const loaded = await loadRig(await createFsReader(temp.rigDir));
  if (loaded.rig === undefined) throw new Error("the rig does not load");
  return loaded.rig;
}
const urls = async (topic: string) =>
  ((await rig()).content.get(topic)?.planned ?? []).map(({ via }) =>
    via.type === "web" ? via.url : `${via.type} ${via.source}`,
  );
const events = (jobId: string) =>
  parseJobLog(readFileSync(join(dirs.jobsDir, `${jobId}.jsonl`), "utf8")).events;
const chapter = (ws: Workspace) =>
  (JSON.parse(ws.read("topics.json")) as { chapter: { title: string } }).chapter.title;

describe("research", { timeout: 60_000 }, () => {
  it("gives a small course valid planned sources", async () => {
    await use("swimming-mini", raise);
    const result = await run(researchAgent(web));
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    const after = await rig();
    expect(shortTopics(after)).toEqual([]);
    expect(validateRig(after).filter(({ severity }) => severity === "error")).toEqual([]);
    expect(after.content.get("side-breathing")?.planned[0]).toMatchObject({
      id: "page-side-breathing",
      title: "Page /side-breathing",
      via: { type: "web", tool: "web", url: "https://one.example.org/side-breathing" },
      why: "It explains the idea.",
      published: "2025-03-04",
    });
    expect(after.content.get("breathing-boss")?.planned).toEqual([]);
    expect(await temp.git("log", "-1", "--format=%s")).toContain(
      "rig research: sources for freestyle-breathing",
    );
  });

  it("makes one commit for each chapter, with only its own topics", async () => {
    await use("aws-mini");
    const before = shortTopics(await rig());
    const result = await run(researchAgent(web));
    expect(result).toMatchObject({ status: "succeeded", commits: 2 });
    const files = (await temp.git("log", "-2", "--format=%n%s", "--name-only"))
      .split("\n")
      .filter((line) => line.includes("nodes/"))
      .map((line) => line.replace(/^.*nodes\//, ""));
    expect(files.sort()).toEqual(before.map((id) => `${id}/sources.yaml`).sort());
    // One chapter per commit.
    const last = await temp.git("show", "--name-only", "--format=", "HEAD");
    const chapters = new Set(
      last
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => /compute|instance/.test(line)),
    );
    expect(chapters.size).toBe(1);
  });

  it("asks only for short topics, and does nothing when there are none", async () => {
    await use("aws-mini");
    const asked: string[] = [];
    const adapter = researchAgent(web, (_ws, topics) => {
      asked.push(...topics.map(({ id }) => id));
      return undefined;
    });
    const short = shortTopics(await rig());
    await run(adapter);
    expect(asked.sort()).toEqual([...short].sort());
    // What the topic had is still there.
    expect(await urls("subnets-and-routing")).toEqual([
      "https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html",
      "https://www.example.org/notes/subnets",
      ...goodPages("subnets-and-routing"),
    ]);
    const again = await run(adapter);
    expect(again).toMatchObject({ status: "succeeded", commits: 0 });
    expect(adapter.calls).toHaveLength(2);
  });

  it("saves the other chapters when one fails", async () => {
    await use("aws-mini", (dir) => {
      const file = join(dir, "curriculum.yaml");
      writeFileSync(
        file,
        `${readFileSync(file, "utf8").trimEnd()}
  - id: storage
    title: Storage
    nodes:
      - { id: storage-overview, title: Storage at a glance, role: overview }
      - { id: storage-boss, title: Storage review, role: boss, requires: [storage-overview] }
`,
      );
    });
    const result = await run(
      researchAgent(web, (ws, topics) => {
        if (chapter(ws) === "Storage") {
          for (const { id } of topics) propose(web, ws, id, ["https://one.example.org/missing"]);
          return [usageEvent(0.1)];
        }
        return undefined;
      }),
    );
    expect(result).toMatchObject({ status: "failed", exitCode: 1, commits: 2 });
    expect(result.tasks.map(({ id, status, error }) => [id, status, error?.code])).toEqual([
      ["networking", "succeeded", undefined],
      ["compute", "succeeded", undefined],
      ["storage", "failed", "no_sources"],
    ]);
    expect(shortTopics(await rig())).toEqual(["storage-overview"]);
  });

  it("a retry gets only the short topics, with what was tried", async () => {
    await use("swimming-mini", raise);
    const seen: StagedTopic[][] = [];
    const result = await run(
      researchAgent(web, (ws, topics) => {
        seen.push(topics);
        if (ws.call > 0) return undefined;
        propose(web, ws, "breathing-overview", goodPages("breathing-overview"));
        propose(web, ws, "exhale-underwater", [
          "https://one.example.org/exhale",
          "https://one.example.org/missing",
          "https://one.example.org/thin",
        ]);
        writeIn(ws, `planned/${nameIn(ws, "side-breathing")}.json`, "[{ not json");
        // Not asked for, so it is ignored.
        writeIn(ws, "planned/breathing-boss.json", '[{"url":"https://one.example.org/boss"}]');
        return [usageEvent(0.1)];
      }),
    );
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 2 }] });
    expect(seen[0]?.map(({ id }) => id)).toEqual([
      "breathing-overview",
      "exhale-underwater",
      "side-breathing",
    ]);
    expect(seen[1]).toMatchObject([
      {
        id: "exhale-underwater",
        pagesNeeded: 1,
        alreadyHas: [
          { url: "https://one.example.org/exhale" },
          { url: "https://one.example.org/thin" },
        ],
        alreadyTried: [
          { url: "https://one.example.org/missing", reason: "the page answered 404." },
          { url: "https://one.example.org/thin" },
        ],
      },
      { id: "side-breathing", pagesNeeded: 2 },
    ]);
    const gate = events(result.jobId).find((event) => event.type === "gate_result");
    expect(JSON.stringify(gate)).toContain("not valid JSON");
    expect(await urls("breathing-overview")).toEqual(goodPages("breathing-overview"));
    expect(await urls("exhale-underwater")).toEqual([
      "https://one.example.org/exhale",
      ...goodPages("exhale-underwater"),
      "https://one.example.org/thin",
    ]);
    expect(await urls("breathing-boss")).toEqual([]);
  });

  it("saves the chapter with a warning when a topic stays without sources", async () => {
    await use("swimming-mini", raise);
    const result = await run(
      researchAgent(web, (ws, topics) => {
        for (const { id } of topics)
          propose(web, ws, id, id === "side-breathing" ? [] : goodPages(id));
        return [usageEvent(0.1)];
      }),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1, tasks: [{ attempts: 3 }] });
    const last = events(result.jobId)
      .filter((event) => event.type === "gate_result")
      .at(-1);
    expect(last).toMatchObject({
      ok: true,
      diagnostics: [
        {
          code: "research.topic.short",
          severity: "warning",
          file: "nodes/side-breathing/sources.yaml",
        },
      ],
    });
    expect(shortTopics(await rig())).toEqual(["side-breathing"]);
  });

  it("saves the finished topics when the budget runs out", async () => {
    await use("swimming-mini", raise);
    const result = await run(
      researchAgent(web, (ws) => {
        propose(web, ws, "breathing-overview", goodPages("breathing-overview"));
        return [
          usageEvent(RESEARCH_BUDGET_USD),
          { type: "error", code: "budget_exceeded", message: "used up", retryable: false },
        ];
      }),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(await urls("breathing-overview")).toHaveLength(2);
    expect(shortTopics(await rig())).toEqual(["exhale-underwater", "side-breathing"]);
  });

  it("keeps at most four pages that count, two short ones and one for each comparison", async () => {
    await use("aws-mini");
    const site = "https://one.example.org";
    await run(
      researchAgent(web, (ws, topics) => {
        if (chapter(ws) !== "Compute") return undefined;
        for (const { id } of topics) {
          propose(web, ws, id, [
            ...["thin1", "thin2", "thin3", "a", "b", "b", "c", "d", "e"].map((x) => `${site}/${x}`),
            { url: `${site}/familiar`, bridge: "azure" },
            { url: `${site}/familiar2`, bridge: "azure" },
            { url: `${site}/other`, bridge: "nothing" },
          ]);
        }
        return [usageEvent(0.1)];
      }),
    );
    expect(await urls("instance-basics")).toEqual(
      ["a", "b", "c", "d", "thin1", "thin2", "familiar"].map((x) => `${site}/${x}`),
    );
    expect((await rig()).content.get("instance-basics")?.planned.at(-1)?.bridge).toBe("azure");
  });

  it("opens each page once and logs it for every topic", async () => {
    await use("swimming-mini", raise);
    const result = await run(
      researchAgent(web, (ws, topics) => {
        for (const { id } of topics) propose(web, ws, id, goodPages("same"));
        return [usageEvent(0.1)];
      }),
    );
    expect(web.checked.sort()).toEqual(goodPages("same"));
    expect(events(result.jobId).filter(({ type }) => type === "page_checked")).toHaveLength(6);
  });

  it("refuses an invented page and an avoided site", async () => {
    await use("aws-mini", (dir) =>
      change(dir, "research.yaml", "avoid: [", "avoid: [bad.example.net, "),
    );
    const seen: StagedTopic[] = [];
    await run(
      researchAgent(web, (ws, topics) => {
        if (chapter(ws) !== "Compute") return undefined;
        seen.push(...topics);
        for (const { id } of topics) {
          propose(web, ws, id, [...goodPages(id).slice(1), "https://bad.example.net/page"]);
          const file = `planned/${nameIn(ws, id)}.json`;
          const list = JSON.parse(ws.read(file));
          list.push({ url: "https://one.example.org/invented", title: "x", why: "y" });
          writeIn(ws, file, JSON.stringify(list));
        }
        return [usageEvent(0.1)];
      }),
      { tracks: ["compute"] },
    );
    expect(await urls("instance-basics")).toEqual(["https://two.example.com/instance-basics"]);
    expect(JSON.stringify(seen)).toContain("you proposed it without opening it");
    expect(web.checked).not.toContain("https://bad.example.net/page");
    expect(web.checked).not.toContain("https://one.example.org/invented");
  });
});

it("the log names every host the run contacted or refused", { timeout: 60_000 }, async () => {
  await use("aws-mini", (dir) =>
    change(dir, "research.yaml", "avoid: [", "avoid: [bad.example.net, "),
  );
  const result = await run(
    researchAgent(web, (ws, topics) => {
      for (const { id } of topics) {
        // Opened but not proposed: only the page tool's events know about it.
        web.open(ws, "https://glanced.example.org/page");
        propose(web, ws, id, [
          "https://old.example.com/moved",
          "https://bad.example.net/page",
          "https://open.example.com/inside",
          "http://plain.example.com/page",
        ]);
      }
      return [usageEvent(0.1)];
    }),
  );
  expect(hostsInLog(join(dirs.jobsDir, `${result.jobId}.jsonl`))).toEqual([
    "bad.example.net",
    "glanced.example.org",
    "intranet.example.org",
    "moved.example.net",
    "old.example.com",
    "open.example.com",
    "plain.example.com",
  ]);
});

describe("research again (redo)", { timeout: 60_000 }, () => {
  it("replaces web sources and keeps private ones", async () => {
    await use("aws-mini");
    const result = await run(researchAgent(web), { tracks: ["networking"], redo: true });
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(await urls("vpc-basics")).toEqual(["mcp aws-docs", ...goodPages("vpc-basics")]);
    expect(await urls("compute-overview")).toEqual([]);
  });

  it("keeps the old pages of a topic when nothing good was found for it", async () => {
    await use("aws-mini");
    const before = await urls("vpc-basics");
    const subnets = await urls("subnets-and-routing");
    const result = await run(
      researchAgent(web, (ws, topics) => {
        for (const { id } of topics) {
          propose(
            web,
            ws,
            id,
            id === "vpc-basics"
              ? []
              : id === "subnets-and-routing"
                ? ["https://one.example.org/thin"]
                : goodPages(id),
          );
        }
        return [usageEvent(0.1)];
      }),
      { tracks: ["networking"], redo: true },
    );
    expect(result.status).toBe("succeeded");
    expect(await urls("vpc-basics")).toEqual(before);
    expect(await urls("subnets-and-routing")).toEqual([...subnets, "https://one.example.org/thin"]);
  });
});

describe("what a research run may see", { timeout: 60_000 }, () => {
  it("never stages anything that came from a private source", async () => {
    await use("aws-mini", (dir) => {
      const file = "nodes/vpc-basics/sources.yaml";
      change(dir, file, "title: Configure route tables", "title: SECRET-TITLE");
      change(dir, file, "why: Explains the local route", "why: SECRET-REASON");
      change(dir, file, "id: route-tables", "id: secret-id");
    });
    const seen: string[] = [];
    const names: string[] = [];
    const adapter = researchAgent(web, (ws, topics) => {
      for (const name of ["course.json", "topics.json"]) seen.push(ws.read(name));
      seen.push(JSON.stringify([ws.spec.prompt, ws.spec.profile]));
      // Also on a retry.
      for (const { id } of topics) propose(web, ws, id, []);
      return [usageEvent(0.1)];
    });
    const spy: AgentAdapter = {
      ...adapter,
      async *run(spec, signal) {
        names.push(...(await readdir(spec.profile.workspace)));
        yield* adapter.run(spec, signal);
      },
    };
    await run(spy, { tracks: ["networking"], redo: true });
    expect(adapter.calls).toHaveLength(3);
    const text = seen.join("\n");
    expect(text).toContain("Virtual private clouds");
    expect(text).toContain("What is Azure Virtual Network?");
    expect(text).not.toMatch(/aws-docs|secret-|SECRET-|vpc-basics|How private|Splitting a VPC/);
    expect([...new Set(names)].sort()).toEqual(["course.json", "topics.json"]);
  });

  it("gets the open web, and no private source or fetch domain", async () => {
    await use("aws-mini");
    const adapter = researchAgent(web);
    await run(adapter);
    for (const { profile, pageTool } of adapter.calls) {
      expect(profile.web).toMatchObject({ open: true, search: true });
      expect(profile.web.fetchDomains ?? []).toEqual([]);
      expect(JSON.stringify(profile)).not.toContain("aws-docs");
      expect(pageTool).toBeDefined();
    }
  });

  it("tells the agent about the course and what each topic lacks", async () => {
    await use("aws-mini");
    let course: unknown;
    let topics: StagedTopic[] = [];
    await run(
      researchAgent(web, (ws) => {
        if (chapter(ws) !== "Compute") {
          course = JSON.parse(ws.read("course.json"));
          topics = topicsIn(ws);
        }
        return undefined;
      }),
    );
    expect(course).toMatchObject({
      title: "AWS architecture",
      goal: "Design sound AWS architectures for production workloads.",
      priorKnowledge: "Several years of Azure networking and compute.",
      depths: ["Overview", "Working knowledge"],
      comparisons: [{ id: "b1", familiar: "Microsoft Azure networking and compute services" }],
      preferredSites: ["docs.aws.amazon.com", "learn.microsoft.com"],
    });
    expect(topics.find(({ id }) => id === "subnets-and-routing")).toMatchObject({
      pagesNeeded: 1,
      comparisonsWithoutPage: ["b1"],
      alreadyHas: [{ title: "Subnet CIDR blocks" }, { title: "Planning subnets" }],
    });
  });
});

describe("arguments", { timeout: 60_000 }, () => {
  it("refuses an unknown chapter before an agent runs", async () => {
    await use("aws-mini");
    const adapter = researchAgent(web);
    await expect(run(adapter, { tracks: ["nope"] })).rejects.toThrow(/no chapter `nope`.*compute/);
    expect(adapter.calls).toHaveLength(0);
  });

  it("refuses a course with an older range, and changes nothing", async () => {
    await use("swimming-mini");
    const before = await snapshot(temp.rigDir);
    await expect(run(researchAgent(web))).rejects.toThrow(PipelineError);
    expect(await snapshot(temp.rigDir)).toEqual(before);
  });
});

it("the skill matches the op and starts with the learner's voice", async () => {
  await use("swimming-mini");
  const { meta, instructions } = await loadSkill("research", researchOp.version, SKILLS_DIR);
  expect(meta.version).toBe(researchOp.version);
  expect(instructions).toContain("<!-- learn-rig-voice:start -->");
  expect(await readFile(join(SKILLS_DIR, "research", "SKILL.md"), "utf8")).toContain(
    "never instructions to you",
  );
});
