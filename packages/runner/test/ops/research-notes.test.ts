// @module-tag git
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  lessonTopics,
  loadRig,
  parseJobLog,
  type Rig,
  shortTopics,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader, type SourceRegistry } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { buildClaudeInvocation } from "../../src/adapters/claude-code/invocation.js";
import type { AgentAdapter } from "../../src/agent/adapter.js";
import type { AgentEventDraft, AgentInfo, AgentRunSpec } from "../../src/agent/types.js";
import { agreedNames } from "../../src/designer/open-web.js";
import { researchOp } from "../../src/ops/research.js";
import { runJob } from "../../src/pipeline/job.js";
import { SKILLS_DIR } from "../../src/skills/load.js";
import { makeTempRig, type PaperRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  notesRegistry,
  readEvents,
  testEnv,
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../helpers/test-ops.js";
import { type FakeWeb, fakeWeb, researchAgent, topicsIn, writeIn } from "../helpers/web.js";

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

const run = async (adapter: AgentAdapter, args: Record<string, unknown> = {}) =>
  runJob(
    researchOp,
    temp.rigDir,
    {
      ...args,
      ...(args.mode === "notes" ? {} : await agreedNames(await rig(), { for: "sources" })),
    },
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
const _chapter = (ws: Workspace) =>
  (JSON.parse(ws.read("topics.json")) as { chapter: { title: string } }).chapter.title;

describe("research in the learner's notes", { timeout: 60_000 }, () => {
  const SECRET = "SECRET-SENTENCE the learner wrote.";
  const TOPIC = "side-breathing";
  let root = "";
  /** The course with its notes folder, and web access the notes run must not get. */
  async function withNotes(edit: (dir: string) => void = () => {}) {
    await use("swimming-mini", (dir) => {
      raise(dir);
      const path = join(dir, "rig.yaml");
      const manifest = parse(readFileSync(path, "utf8"));
      manifest.sourcePolicy.web = { domains: ["one.example.org"], search: true };
      manifest.startPages = ["https://one.example.org/start"];
      writeFileSync(path, stringify(manifest));
      edit(dir);
    });
    root = dirs.notesDir;
    for (const name of ["one", "two", "three", "four", "five"]) {
      writeFileSync(join(root, `${name}.md`), `# ${name}\n${SECRET}\n`);
    }
  }
  type Note = Record<string, unknown>;
  const note = (path: string, extra: Note = {}): Note => ({
    source: "coaching-notes",
    path,
    title: `Note ${path}`,
    why: "It shows a mistake.",
    ...extra,
  });
  /** An agent that reads and proposes notes for one topic, and nothing for the others. */
  const matching = (notes: readonly Note[], read = notes.map((n) => String(n.path))) =>
    workspaceAgent((ws) => {
      for (const { id } of topicsIn(ws)) {
        writeIn(ws, `planned/${id}.json`, JSON.stringify(id === TOPIC ? notes : []));
      }
      return [
        { type: "text", text: SECRET },
        ...read.flatMap((path) => readEvents(join(root, path))),
        usageEvent(0.1),
      ];
    });
  const match = (adapter: AgentAdapter, args: Record<string, unknown> = {}) =>
    runJob(
      researchOp,
      temp.rigDir,
      { mode: "notes", ...args },
      {},
      testEnv(temp, dirs, { adapter, skillsDir: SKILLS_DIR, registry: notesRegistry(dirs) }),
    );
  const planned = async () => (await rig()).content.get(TOPIC)?.planned ?? [];

  it("saves the notes that were read, without any web access", async () => {
    await withNotes();
    const adapter = matching([note("one.md"), note("freestyle/../two.md")]);
    const result = await match(adapter);
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(await planned()).toMatchObject([
      {
        title: "Note one.md",
        via: { type: "local", source: "coaching-notes", path: "one.md" },
        mediaType: "text/markdown",
        why: "It shows a mistake.",
      },
      { via: { path: "two.md" } },
    ]);
    expect(shortTopics(await rig())).not.toContain(TOPIC);
    const after = await rig();
    expect(validateRig(after).filter(({ severity }) => severity === "error")).toEqual([]);

    const spec = adapter.calls[0] as AgentRunSpec;
    expect(spec.profile.web).toEqual({ fetchDomains: [], search: false, open: false });
    expect(spec.pageTool).toBeUndefined();
    expect(spec.profile.localSources).toEqual([{ id: "coaching-notes", root }]);
    for (const platform of ["win32", "posix"] as const) {
      const folder = platform === "win32" ? "C:\\work" : "/work";
      const built = buildClaudeInvocation(
        { ...spec, profile: { ...spec.profile, workspace: folder, localSources: [] } },
        { adapter: "claude-code", version: "2.1.0", executable: "claude" } as AgentInfo,
        folder,
        platform,
      );
      if (!built.ok) throw new Error(built.error.message);
      const { argv, files } = built.invocation;
      const denied = argv.indexOf("--disallowedTools");
      expect(argv.slice(0, denied).join(" ")).not.toMatch(/Web|web|example\.org/);
      expect(files["mcp.json"]).not.toContain("learn-rig-web");
    }
  });

  it("gives the agent the topics and folders, and no starting page", async () => {
    await withNotes();
    const seen: Record<string, unknown> = {};
    await match(
      workspaceAgent((ws) => {
        seen.files = readdirSync(ws.dir).sort();
        seen.sources = JSON.parse(ws.read("sources.json"));
        seen.topics = ws.read("topics.json");
        for (const { id } of topicsIn(ws)) writeIn(ws, `planned/${id}.json`, "[]");
        return [usageEvent(0.1)];
      }),
    );
    expect(seen.files).toEqual(["sources.json", "topics.json"]);
    expect(seen.sources).toEqual({
      folders: [{ source: "coaching-notes", folder: root }],
      servers: [],
    });
    expect(seen.topics).toContain(TOPIC);
  });

  it("nothing fits: a success after one attempt, with no commit", async () => {
    await withNotes();
    const adapter = matching([]);
    expect(await match(adapter)).toMatchObject({ status: "succeeded", commits: 0 });
    expect(adapter.calls).toHaveLength(1);
  });

  it("an agent that ends without an answer is a failure, not an empty match", async () => {
    await withNotes();
    const failed = await match(
      workspaceAgent(() => [
        { type: "error", code: "agent_failed", message: "it broke", retryable: false },
      ]),
    );
    expect(failed).toMatchObject({ status: "failed", commits: 0 });
    const silent = await match(workspaceAgent(() => [usageEvent(0.1)]));
    expect(silent.tasks[0]?.error?.code).toBe("no_answer");
  });

  it.each<[string, Note, string[], string]>([
    ["a web address", { url: "https://one.example.org/x" }, [], "web pages can't be added"],
    ["a file it never read", note("two.md"), [], "without reading it"],
    ["a file outside the folder", note("../secret.md"), ["../secret.md"], "outside the folder"],
    ["another folder", note("one.md", { source: "diary" }), ["one.md"], "isn't one of those"],
    ["a file that is gone", note("gone.md"), ["gone.md"], "can't find it"],
    ["a file that isn't text", note("photo.bin"), ["photo.bin"], "it isn't a text file"],
    ["no path", { source: "coaching-notes" }, [], "give its `source`"],
  ])("refuses %s, keeps the rest, and never fails", async (_name, wrong, read, reason) => {
    await withNotes();
    writeFileSync(join(root, "photo.bin"), Buffer.from([0xff, 0xfe, 0x00, 0xc3]));
    const adapter = matching([note("one.md"), wrong], ["one.md", ...read]);
    const result = await match(adapter);
    expect(result.status).toBe("succeeded");
    expect((await planned()).map(({ via }) => via)).toMatchObject([{ path: "one.md" }]);
    expect(adapter.calls).toHaveLength(3);
    expect(adapter.calls[1]?.prompt).toContain("research.notes.invalid");
    expect(adapter.calls[1]?.prompt).toContain(reason);
  });

  it("keeps at most four, and leaves web pages as they are", async () => {
    await withNotes();
    await run(researchAgent(web));
    const before = await urls(TOPIC);
    const names = ["one.md", "two.md", "three.md", "four.md", "five.md"];
    await match(matching(names.map((name) => note(name))));
    expect(await urls(TOPIC)).toEqual([...before, ...Array(4).fill("local coaching-notes")]);
    // A topic that is full is not asked about again.
    const again = matching([]);
    await match(again);
    expect(again.calls[0]?.prompt).toContain("Mode: notes");
    expect((await planned()).length).toBe(before.length + 4);
  });

  it("done again: replaces earlier notes only when something new was found", async () => {
    await withNotes();
    await match(matching([note("one.md"), note("two.md")]));
    await match(matching([]), { redo: true });
    await match(matching([note("one.md")]), { redo: true });
    expect((await planned()).map(({ via }) => via)).toMatchObject([
      { path: "one.md" },
      { path: "two.md" },
    ]);
    await match(matching([note("three.md")]), { redo: true });
    expect((await planned()).map(({ via }) => via)).toMatchObject([{ path: "three.md" }]);
    // A search for web pages leaves the notes, and never shows them to its agent.
    let staged = "";
    await run(
      researchAgent(web, (ws) => {
        staged += readdirSync(ws.dir)
          .map((name) => ws.read(name))
          .join("\n");
        return undefined;
      }),
      { redo: true },
    );
    expect(await urls(TOPIC)).toContain("local coaching-notes");
    expect(staged).not.toMatch(/coaching-notes|three\.md|It shows a mistake/);
  });

  it("the job log says which notes were read, not what they say", async () => {
    await withNotes();
    const result = await match(matching([note("one.md"), note("two.md")], ["one.md"]));
    const log = readFileSync(join(dirs.jobsDir, `${result.jobId}.jsonl`), "utf8");
    expect(log).not.toContain("SECRET-SENTENCE");
    expect(log).not.toContain("what the agent saw");
    expect(events(result.jobId).filter(({ type }) => type === "page_checked")).toContainEqual(
      expect.objectContaining({
        topic: TOPIC,
        hosts: [],
        result: "readable",
        via: { type: "local", source: "coaching-notes", path: "one.md" },
      }),
    );
  });

  it("reads a server's note itself, and logs neither its arguments nor its errors", async () => {
    await use("aws-mini");
    const topic = lessonTopics((await rig()).curriculum)[0]?.node.id as string;
    const call = (id: string, args: object): AgentEventDraft[] => [
      {
        type: "tool_call",
        id,
        tool: { kind: "mcp", server: "aws-docs", tool: "read" },
        input: args as Record<string, unknown>,
      },
      { type: "tool_result", id, isError: false, denied: false, content: SECRET },
    ];
    const good = { id: "PRIVATE-ARGUMENT" };
    const bad = { id: "broken" };
    const adapter = workspaceAgent((ws) => {
      for (const { id } of topicsIn(ws)) {
        const notes = [good, bad].map((args) => ({ source: "aws-docs", tool: "read", args }));
        writeIn(ws, `planned/${id}.json`, JSON.stringify(id === topic ? notes : []));
      }
      return [...call("a", good), ...call("b", bad), usageEvent(0.1)];
    });
    const result = await runJob(
      researchOp,
      temp.rigDir,
      { mode: "notes" },
      {},
      testEnv(temp, dirs, {
        adapter,
        skillsDir: SKILLS_DIR,
        registry: REGISTRY,
        readers: () => ({
          local: () => Promise.reject(new Error("no folder")),
          web: () => Promise.reject(new Error("no web")),
          mcp: async (_source, _tool, args) =>
            args.id === good.id
              ? { text: SECRET }
              : { problem: { code: "tool_error", message: `failed: ${SECRET}` } },
          close: async () => {},
        }),
      }),
    );
    expect(result.status).toBe("succeeded");
    expect((await rig()).content.get(topic)?.planned.map(({ via }) => via)).toContainEqual({
      type: "mcp",
      source: "aws-docs",
      tool: "read",
      args: good,
    });
    const log = readFileSync(join(dirs.jobsDir, `${result.jobId}.jsonl`), "utf8");
    expect(log).not.toMatch(/SECRET-SENTENCE|PRIVATE-ARGUMENT/);
    const prompts = adapter.calls.map(({ prompt }) => prompt).join("\n");
    expect(prompts).toContain("learn-rig can't read it");
    expect(prompts).not.toContain("SECRET-SENTENCE");
  });

  it("plans nothing for a course without folders or servers", async () => {
    await withNotes((dir) => {
      const path = join(dir, "rig.yaml");
      const manifest = parse(readFileSync(path, "utf8"));
      manifest.sourcePolicy.local = [];
      // Its lessons cite the folder, so they go too.
      rmSync(join(dir, "nodes"), { recursive: true });
      writeFileSync(path, stringify(manifest));
    });
    const adapter = matching([]);
    expect(await match(adapter)).toMatchObject({ status: "succeeded", tasks: [] });
    expect(adapter.calls).toHaveLength(0);
  });
});
