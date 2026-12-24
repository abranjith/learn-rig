// @module-tag git
import { mkdirSync, readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  loadRig,
  parseJobLog,
  type Rig,
  type SourceRecord,
  splitFrontMatter,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { expect, it, vi } from "vitest";
import { parse, stringify } from "yaml";
import { jobLogPath } from "../../src/job/log.js";
import { refreshOp } from "../../src/ops/refresh.js";
import { revertOp } from "../../src/ops/revert.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { hashSourceText } from "../../src/sources/normalize.js";
import { readProblem } from "../../src/sources/types.js";
import { AUTHOR_SKILLS, authorQuestion } from "../helpers/author.js";
import { makeTempRig } from "../helpers/temp-repo.js";
import { makeJobDirs, snapshot, testEnv, workspaceAgent } from "../helpers/test-ops.js";

const node = "vpc-basics";
const prefix = `nodes/${node}`;
const sourceFile = `${prefix}/sources.yaml`;
const overlay = `${prefix}/bridges/azure.md`;
const previousText = "The previously recorded content.";
const newText = "The published source now says something different.";
const awsRegistry = {
  "aws-docs": {
    type: "mcp" as const,
    readTools: [],
    addedAt: "2026-12-14T00:00:00Z",
    server: { id: "aws-docs", transport: "stdio" as const, command: "unused", args: [], env: {} },
  },
};

async function loaded(dir: string): Promise<Rig> {
  const result = await loadRig(await createFsReader(dir));
  if (result.rig === undefined) throw new Error("fixture unavailable");
  expect(result.diagnostics).toEqual([]);
  return result.rig;
}

async function arrange() {
  const temp = await makeTempRig("aws-mini");
  const dirs = await makeJobDirs();
  const file = join(temp.rigDir, sourceFile);
  const text = await readFile(file, "utf8");
  await writeFile(file, text.replace(/sha256:[0-9a-f]{64}/g, await hashSourceText(previousText)));
  await temp.git("commit", "-qam", "record fixture source content");
  const before = await snapshot(temp.rigDir);
  const rig = await loaded(temp.rigDir);
  return {
    temp,
    dirs,
    before,
    rig,
    async cleanup() {
      await temp.cleanup();
      await dirs.cleanup();
    },
  };
}

it.each([
  { id: "s2", levels: ["L0"], refreshOverlay: false },
  { id: "s5", levels: [], refreshOverlay: true },
  { id: "s1", levels: ["L0", "L1"], refreshOverlay: true },
])(
  "refreshes the units citing $id in one commit",
  async ({ id, levels, refreshOverlay }) => {
    const setup = await arrange();
    const { temp, dirs, before, rig } = setup;
    try {
      const stale = rig.content.get(node)?.sources.find((record) => record.id === id);
      if (stale?.via.type !== "web") throw new Error("expected a web record");
      const { url } = stale.via;
      const close = vi.fn(async () => {});
      const adapter = workspaceAgent((ws) => {
        expect(ws.read("context/planned-sources.md")).toContain("What is Azure Virtual Network?");
        expect(Object.keys(parse(ws.read("context/sources.yaml")))).toEqual(["records"]);
        expect(ws.read("context/changed-sources.md")).toContain(`"id": "${id}"`);
        const page = readdirSync(join(ws.dir, "context/pages")).find((name) =>
          ws.read(`context/pages/${name}`).includes(url),
        );
        if (!page) throw new Error("missing page");
        mkdirSync(join(ws.dir, "out", "bridges"), { recursive: true });
        for (const level of levels) {
          const layer = splitFrontMatter(ws.read(`current/${level}.md`)).body;
          ws.write(`out/${level}.md`, layer);
          const previous = parse(ws.read(`current/${level}.questions.yaml`)) as {
            items: unknown[];
          };
          ws.write(
            `out/${level}.questions.yaml`,
            stringify({ items: [...previous.items, authorQuestion(9), authorQuestion(10)] }),
          );
        }
        if (refreshOverlay) {
          const old = ws.read("current/bridges/azure.md");
          const { body } = splitFrontMatter(old);
          ws.write("out/bridges/azure.md", body);
          for (const level of ["L0", "L1"]) {
            const previous = parse(ws.read(`current/${level}.bridge-questions.yaml`)) as {
              items: { tests: string }[];
            };
            const items =
              previous.items.length > 0
                ? previous.items
                : [{ ...authorQuestion(8, "q-new-bridge", "m1"), bridge: "azure" }];
            ws.write(`out/${level}.bridge-questions.yaml`, stringify({ items }));
          }
        }
        ws.write("sources.json", JSON.stringify([{ id, via: stale.via }]));
        if (id === "s2" && ws.call === 0) return [];
        if (id === "s2") expect(ws.spec.prompt).toContain("source.unrecorded");
        return [
          {
            type: "tool_call",
            id: "write",
            tool: { kind: "file_write", path: "out/L0.md" },
            input: { content: newText },
          },
          {
            type: "tool_call",
            id: "read",
            tool: { kind: "file_read", path: `context/pages/${page}` },
            input: { url },
          },
          { type: "tool_result", id: "read", isError: false, denied: false, content: newText },
        ];
      });
      const env = testEnv(temp, dirs, {
        skillsDir: AUTHOR_SKILLS,
        registry: awsRegistry,
        clock: () => new Date("2026-12-14T20:00:00Z"),
        adapter,
        readers: () => ({
          web: async (candidate) => ({ text: candidate === url ? newText : previousText }),
          mcp: async () => ({ text: previousText }),
          local: async () => readProblem("not_allowed", "no local sources"),
          close,
        }),
      });
      const dry = await dryRunJob(refreshOp, temp.rigDir, { node }, {}, env);
      expect(dry).toMatchObject({
        exitCode: 0,
        tasks: [{ id: "refresh-vpc-basics" }],
        planReport: { checked: 5, changed: [{ recordId: id }] },
      });
      expect(await snapshot(temp.rigDir)).toEqual(before);
      expect(adapter.calls).toHaveLength(0);
      const result = await runJob(refreshOp, temp.rigDir, { node }, {}, env);
      expect(result).toMatchObject({ exitCode: 0, commits: 1 });
      expect(close.mock.calls.length).toBeGreaterThanOrEqual(3);
      const after = await snapshot(temp.rigDir);
      expect(new Set(Object.keys(after).filter((path) => after[path] !== before[path]))).toEqual(
        new Set([
          sourceFile,
          ...levels.map((level) => `${prefix}/${level}.md`),
          ...(refreshOverlay ? [overlay] : []),
          `${prefix}/practice.yaml`,
        ]),
      );
      const newHash = await hashSourceText(newText);
      const stripRecord = (text: string | undefined) =>
        (text ?? "")
          .split(/(?=^ {2}- id: )/m)
          .filter((part) => !part.startsWith(`  - id: ${id}\n`));
      expect(stripRecord(after[sourceFile])).toEqual(stripRecord(before[sourceFile]));
      const records = parse(after[sourceFile] ?? "") as { records: SourceRecord[] };
      expect(records.records.find((record) => record.id === id)).toMatchObject({
        hash: newHash,
        fetchedAt: "2026-12-14T20:00:00.000Z",
        via: stale.via,
      });
      const changedRig = await loaded(temp.rigDir);
      expect(validateRig(changedRig, { previous: rig })).toEqual([]);
      const practice = changedRig.content.get(node)?.practice ?? [];
      expect(practice.find((item) => item.id === "fc-vpc")).toMatchObject({ from: "r1" });
      expect(practice.find((item) => item.id === "q-vpc-range")?.retired).toBe(false);
      const logText = await readFile(jobLogPath(dirs.jobsDir, result.jobId), "utf8");
      expect(logText).not.toContain(newText);
      const log = parseJobLog(logText);
      expect(log.events.filter(({ type }) => type === "source_checked")).toHaveLength(5);
      expect(log.events).toContainEqual(
        expect.objectContaining({
          type: "source_checked",
          result: "changed",
          recordId: id,
          hash: newHash,
        }),
      );
      const again = await runJob(refreshOp, temp.rigDir, { node }, {}, env);
      expect(again).toMatchObject({
        exitCode: 0,
        commits: 0,
        tasks: [],
        planReport: { unchanged: 5 },
      });
      expect((await runJob(revertOp, temp.rigDir, { job: result.jobId }, {}, env)).exitCode).toBe(
        0,
      );
      expect(await snapshot(temp.rigDir)).toEqual(before);
    } finally {
      await setup.cleanup();
    }
  },
  90000,
);

it("can replace claims from unreadable sources without changing the old record", async () => {
  const setup = await arrange();
  const { temp, dirs, before, rig } = setup;
  try {
    const old = rig.content.get(node)?.sources.find(({ id }) => id === "s2");
    if (old?.via.type !== "web") throw new Error("expected a web record");
    const url = old.via.url;
    const adapter = workspaceAgent((ws) => {
      const current = splitFrontMatter(ws.read("current/L0.md")).body;
      if (ws.call > 0) expect(ws.spec.prompt).toContain("source.unreadable");
      mkdirSync(join(ws.dir, "out"));
      ws.write("out/L0.md", ws.call === 0 ? current : current.replace('cite="s2"', 'cite="s1"'));
      const previous = parse(ws.read("current/L0.questions.yaml")) as { items: unknown[] };
      ws.write(
        "out/L0.questions.yaml",
        stringify({ items: [...previous.items, authorQuestion(9), authorQuestion(10)] }),
      );
      ws.write("sources.json", "[]");
      return [];
    });
    const env = testEnv(temp, dirs, {
      skillsDir: AUTHOR_SKILLS,
      registry: awsRegistry,
      adapter,
      readers: () => ({
        web: async (candidate) =>
          candidate === url ? readProblem("http_status", "404") : { text: previousText },
        mcp: async () => ({ text: previousText }),
        local: async () => readProblem("not_allowed", "no local sources"),
        close: async () => {},
      }),
    });
    const skipped = await runJob(refreshOp, temp.rigDir, { node }, {}, env);
    expect(skipped).toMatchObject({
      exitCode: 0,
      commits: 0,
      planReport: { unreadable: [{ recordId: "s2" }], notRefreshed: [{ levels: ["L0"] }] },
    });
    expect(adapter.calls).toHaveLength(0);
    const refreshed = await runJob(
      refreshOp,
      temp.rigDir,
      { node, includeUnreadable: true },
      {},
      env,
    );
    expect(refreshed).toMatchObject({ exitCode: 0, commits: 1, tasks: [{ attempts: 2 }] });
    const after = await snapshot(temp.rigDir);
    expect(after[sourceFile]).toBe(before[sourceFile]);
    const next = await runJob(refreshOp, temp.rigDir, { node }, {}, env);
    expect(next).toMatchObject({
      exitCode: 0,
      commits: 0,
      planReport: { checked: 4, skipped: { uncitedRecords: 1 } },
    });
  } finally {
    await setup.cleanup();
  }
}, 90000);

/** One changed page and one that can't be read, and an agent that fails when it is started. */
async function changedSource(texts: Record<string, string | undefined>) {
  const setup = await arrange();
  const urls = new Map(
    (setup.rig.content.get(node)?.sources ?? []).flatMap(({ id, via }) =>
      via.type === "web" ? [[via.url, id] as const] : [],
    ),
  );
  const adapter = workspaceAgent((ws) => {
    mkdirSync(join(ws.dir, "out"), { recursive: true });
    ws.write(
      "out/L0.md",
      splitFrontMatter(ws.read("current/L0.md")).body.replace('cite="s2"', 'cite="s1"'),
    );
    const previous = parse(ws.read("current/L0.questions.yaml")) as { items: unknown[] };
    ws.write(
      "out/L0.questions.yaml",
      stringify({ items: [...previous.items, authorQuestion(9), authorQuestion(10)] }),
    );
    ws.write("sources.json", "[]");
    return [];
  });
  const env = testEnv(setup.temp, setup.dirs, {
    skillsDir: AUTHOR_SKILLS,
    registry: awsRegistry,
    adapter,
    readers: () => ({
      web: async (candidate) => {
        const id = urls.get(candidate) ?? "";
        if (!(id in texts)) return { text: previousText };
        const text = texts[id];
        return text === undefined ? readProblem("http_status", "404") : { text };
      },
      mcp: async () => ({ text: previousText }),
      local: async () => readProblem("not_allowed", "no local sources"),
      close: async () => {},
    }),
  });
  const run = (args: Record<string, unknown> = {}) =>
    runJob(refreshOp, setup.temp.rigDir, { node, ...args }, {}, env);
  const plan = async (jobId: string) => {
    const text = await readFile(jobLogPath(setup.dirs.jobsDir, jobId), "utf8");
    const { events } = parseJobLog(text);
    const plans = events.flatMap((event) => (event.type === "refresh_plan" ? [event] : []));
    expect(plans).toHaveLength(1);
    return { text, events, plan: plans[0] as NonNullable<(typeof plans)[0]> };
  };
  return { ...setup, env, adapter, run, plan, texts };
}

it("a check is a job with no tasks, no agent and no commit, and its log has the whole list", async () => {
  const setup = await changedSource({ s2: newText, s5: undefined });
  try {
    const { adapter: _none, ...env } = setup.env;
    const result = await runJob(refreshOp, setup.temp.rigDir, { node, checkOnly: true }, {}, env);
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 0, tasks: [] });
    const { text, events, plan } = await setup.plan(result.jobId);
    expect(events.find(({ type }) => type === "job_plan")).toMatchObject({ tasks: [] });
    expect(plan).toMatchObject({
      digest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      checked: 5,
      unchanged: 3,
      changed: [{ node, recordId: "s2", via: { type: "web" }, fetchedAt: expect.any(String) }],
      unreadable: [{ node, recordId: "s5", code: "http_status" }],
      rewrite: [{ node, levels: ["L0"], bridges: [], checkedByPerson: [] }],
      leftAlone: [{ node, levels: [], bridges: ["azure"] }],
    });
    expect(result.planReport).toMatchObject({ digest: plan.digest, rewrite: plan.rewrite });
    for (const secret of [newText, previousText]) expect(text).not.toContain(secret);
    expect(await snapshot(setup.temp.rigDir)).toEqual(setup.before);
  } finally {
    await setup.cleanup();
  }
}, 60_000);

it("the digest stands for the sources, their results and the list", async () => {
  const setup = await changedSource({ s2: newText, s5: undefined });
  try {
    const digest = async (args: Record<string, unknown> = {}) =>
      (await setup.plan((await setup.run({ checkOnly: true, ...args })).jobId)).plan.digest;
    const first = await digest();
    expect(await digest()).toBe(first);
    expect(await digest({ includeUnreadable: true })).not.toBe(first);
    setup.texts.s2 = "Another text.";
    const other = await digest();
    expect(other).not.toBe(first);
    setup.texts.s2 = undefined;
    expect([first, other]).not.toContain(await digest());
  } finally {
    await setup.cleanup();
  }
}, 60_000);

it("rewrites what was agreed to, and nothing once the sources changed again", async () => {
  const setup = await changedSource({ s2: newText });
  try {
    const check = async () => (await setup.plan((await setup.run({ checkOnly: true })).jobId)).plan;
    const { digest } = await check();
    setup.texts.s2 = "It changed once more.";
    const stale = await setup.run({ expect: digest });
    expect(stale).toMatchObject({
      status: "failed",
      exitCode: 3,
      commits: 0,
      stop: {
        code: "plan_failed",
        message:
          "the sources changed again since this list was made; nothing was rewritten. Look at the new list and run the command again",
      },
    });
    expect((await setup.plan(stale.jobId)).plan.digest).not.toBe(digest);
    expect(setup.adapter.calls).toHaveLength(0);
    expect(await snapshot(setup.temp.rigDir)).toEqual(setup.before);
    const agreed = await setup.run({ expect: (await check()).digest });
    expect(agreed).toMatchObject({ exitCode: 0, commits: 1 });
  } finally {
    await setup.cleanup();
  }
}, 60_000);
