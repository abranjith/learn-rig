// @module-tag git
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, parseJobLog, phaseStates, rigCoverage, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { jobLogPath } from "../../src/job/log.js";
import { authorOp } from "../../src/ops/author.js";
import { bridgeAddOp } from "../../src/ops/bridge-add.js";
import { revertOp } from "../../src/ops/revert.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { loadSkill } from "../../src/skills/load.js";
import { hashSourceText } from "../../src/sources/normalize.js";
import {
  AUTHOR_SKILLS,
  authoredBody,
  authorQuestion,
  writeBridgeQuestions,
  writeLesson,
  writeOverlay,
} from "../helpers/author.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  snapshot,
  testEnv,
  workspaceAgent,
} from "../helpers/test-ops.js";

const node = "subnets-and-routing";
const args = { level: "L1", node };
const root = `nodes/${node}`;
let temp: TempRig;
let dirs: JobDirs;

beforeEach(async () => {
  temp = await makeTempRig("aws-mini", { layout: "parent-repo" });
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

function env(script: Parameters<typeof workspaceAgent>[0]) {
  return testEnv(temp, dirs, {
    adapter: workspaceAgent(script),
    clock: () => new Date("2026-12-14T00:00:00Z"),
    skillsDir: AUTHOR_SKILLS,
    registry: {
      "aws-docs": {
        type: "mcp",
        readTools: [],
        addedAt: "2026-12-14T00:00:00Z",
        server: {
          id: "aws-docs",
          transport: "stdio",
          command: "private-program",
          args: [],
          env: { PRIVATE_VALUE: "secret-test" },
        },
      },
    },
  });
}

describe("author pipeline", { timeout: 60_000 }, () => {
  it.each([false, true])("requires a read before citing a planned page (read %s)", async (read) => {
    const path = join(temp.rigDir, root, "sources.yaml");
    const before = readFileSync(path, "utf8");
    const head = await temp.git("rev-parse", "HEAD");
    const url = "https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html";
    let calls = 0;
    const full = "Page text".repeat(9000);
    const result = await runJob(
      authorOp,
      temp.rigDir,
      args,
      {},
      {
        ...env((ws) => {
          expect(ws.read("context/planned-sources.md")).toContain(url);
          expect(ws.read("context/planned-sources.md")).toContain("Do not cite");
          expect(ws.read("context/pages/01.md")).toHaveLength(60000);
          expect(ws.read("context/rig.md")).not.toContain("docs.aws.amazon.com");
          expect(ws.spec.profile.web.fetchDomains).toEqual([]);
          expect(ws.read("context/sources.yaml")).not.toContain(url);
          writeLesson(ws, { cite: "s4" });
          ws.write(
            "site-requests.json",
            JSON.stringify([{ page: "https://other.example/guide", reason: "More detail" }]),
          );
          writeBridgeQuestions(ws, ["azure"]);
          ws.write(
            "sources.json",
            JSON.stringify([{ id: "s4", via: { type: "web", tool: "WebFetch", url } }]),
          );
          return read
            ? [
                {
                  type: "tool_call",
                  id: "r",
                  tool: { kind: "file_read", path: join(ws.dir, "context/pages/01.md") },
                  input: { url },
                },
                {
                  type: "tool_result",
                  id: "r",
                  isError: false,
                  denied: false,
                  content: "Page text",
                },
              ]
            : [];
        }),
        readers: () => ({
          web: async (candidate) => {
            calls++;
            return candidate === url
              ? { text: full }
              : { problem: { code: "failed", message: "missing" } };
          },
          local: async () => ({ text: "" }),
          mcp: async () => ({ text: "" }),
          close: async () => {},
        }),
      },
    );
    expect(result.tasks[0]?.siteRequests).toMatchObject([
      { depth: "L1", page: "https://other.example/guide" },
    ]);
    expect(calls).toBe(2);
    const log = parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8"));
    expect(log.events.filter((e) => e.type === "site_requested")).toMatchObject([
      { node, level: "L1", saved: read, page: "https://other.example/guide" },
    ]);
    if (!read) {
      expect(JSON.stringify(result)).toContain("source.unrecorded");
      expect(await temp.git("rev-parse", "HEAD")).toBe(head);
    } else {
      expect(result).toMatchObject({ exitCode: 0, commits: 1 });
      const after = readFileSync(path, "utf8");
      expect(after.slice(after.indexOf("planned:"), after.indexOf("requests:"))).toBe(
        before.slice(before.indexOf("planned:"), before.indexOf("requests:")),
      );
      expect(parse(after).requests).toEqual([
        { page: "https://other.example/guide", reason: "More detail", depth: "L1" },
      ]);
      expect(parse(after).records.at(-1)).toMatchObject({
        id: "s4",
        hash: await hashSourceText(full),
      });
    }
  });

  it("logs requests without changing an older contract", async () => {
    for (const topic of [node, "vpc-basics"]) {
      const path = join(temp.rigDir, "nodes", topic, "sources.yaml");
      writeFileSync(path, readFileSync(path, "utf8").replace(/^planned:.*/ms, ""));
    }
    const manifest = join(temp.rigDir, "rig.yaml");
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace("^1.3.0", "^1.2.0"));
    await temp.git("rm", "--", "rigs/aws-mini/research.yaml");
    await temp.git("commit", "-qam", "older course");
    const result = await runJob(
      authorOp,
      temp.rigDir,
      args,
      {},
      env((ws) => {
        writeLesson(ws);
        writeBridgeQuestions(ws, ["azure"]);
        ws.write(
          "site-requests.json",
          JSON.stringify([{ site: "other.example", reason: "Details" }]),
        );
        return [];
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    const log = parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8"));
    expect(log.events.filter((e) => e.type === "site_requested")).toMatchObject([
      { saved: false, site: "other.example" },
    ]);
    expect(readFileSync(join(temp.rigDir, root, "sources.yaml"), "utf8")).not.toContain(
      "requests:",
    );
  });

  it("commits runner-built content, validates it and reverts it byte for byte", async () => {
    const previous = await snapshot(temp.rigDir);
    const result = await runJob(
      authorOp,
      temp.rigDir,
      args,
      {},
      env((ws) => {
        expect(ws.read("context/layers/L0.md")).toBe(previous[`${root}/L0.md`]);
        expect(existsSync(join(ws.dir, "context/layers/L1.md"))).toBe(false);
        expect(ws.read("context/rig.md")).not.toMatch(/private-program|secret-test/);
        writeLesson(ws, {
          body: `---\nstatus: reviewed\nsources: [fabricated]\n---\n\n${authoredBody("s2 s1")}`,
        });
        ws.write("practice.yaml", "corrupt");
        ws.write("sources.yaml", "corrupt");
        writeBridgeQuestions(ws, ["azure"]);
        return [];
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(await temp.git("log", "-1", "--format=%B")).toContain(`Rig-Scope: node:${node}/L1`);
    const { rig, diagnostics } = await loadRig(await createFsReader(temp.rigDir));
    if (rig === undefined) throw new Error("rig failed to load");
    expect([...diagnostics, ...validateRig(rig)]).toEqual([]);
    expect(rig.content.get(node)?.layers.find(({ level }) => level === 1)?.meta).toMatchObject({
      status: "draft",
      sources: ["s2", "s1"],
      generated: { op: "author", job: result.jobId },
    });
    expect(
      rig.content
        .get(node)
        ?.practice.filter(({ level, bridge }) => level === "L1" && bridge === "azure"),
    ).toHaveLength(1);
    expect(readFileSync(join(temp.rigDir, root, "bridges/azure.md"), "utf8")).toBe(
      previous[`${root}/bridges/azure.md`],
    );
    expect(
      rig.content
        .get(node)
        ?.practice.filter(({ level, bridge }) => level === "L1" && bridge === undefined),
    ).toHaveLength(4);
    expect(
      readFileSync(join(temp.rigDir, root, "practice.yaml"), "utf8").startsWith(
        previous[`${root}/practice.yaml`] ?? "",
      ),
    ).toBe(true);
    expect(
      (
        await runJob(
          revertOp,
          temp.rigDir,
          { job: result.jobId },
          {},
          env(() => []),
        )
      ).exitCode,
    ).toBe(0);
    expect(await snapshot(temp.rigDir)).toEqual(previous);
  });

  it("rewrites the lessons that asked in one job, and clears only that depth's requests", async () => {
    const topics = ["vpc-basics", node];
    const requests = (topic: string) =>
      parse(readFileSync(join(temp.rigDir, "nodes", topic, "sources.yaml"), "utf8")).requests;
    for (const topic of topics) {
      const path = join(temp.rigDir, "nodes", topic, "sources.yaml");
      const kept = readFileSync(path, "utf8").replace(/^requests:.*/ms, "");
      const asked = ["L0", "L1"].map(
        (depth) => `  - { site: new.example, reason: More, depth: ${depth} }\n`,
      );
      writeFileSync(path, `${kept.trimEnd()}\nrequests:\n${asked.join("")}`);
    }
    await temp.git("commit", "-qam", "requests");
    const result = await runJob(
      authorOp,
      temp.rigDir,
      { level: "L1", nodes: topics, regenerate: true },
      {},
      env((ws) => {
        writeLesson(ws);
        writeBridgeQuestions(ws, ["azure"]);
        return [];
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 2 });
    expect(result.tasks.map(({ scope }) => scope).sort()).toEqual([
      `node:${node}/L1`,
      "node:vpc-basics/L1",
    ]);
    for (const topic of topics) {
      expect(requests(topic)).toEqual([{ site: "new.example", reason: "More", depth: "L0" }]);
    }
  });

  it("feeds author and citation errors back to the next attempt", async () => {
    const result = await runJob(
      authorOp,
      temp.rigDir,
      args,
      {},
      env((ws) => {
        writeLesson(
          ws,
          ws.call === 0
            ? { questions: [1, 2, 3].map((value) => authorQuestion(value)), cite: "" }
            : {},
        );
        writeBridgeQuestions(ws, ["azure"]);
        return [];
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1, tasks: [{ attempts: 2 }] });
    const log = parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8"));
    const first = log.events.find(({ type }) => type === "gate_result");
    expect(first).toMatchObject({
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: "citation.missing" }),
        expect.objectContaining({ code: "author.followups.pool" }),
      ]),
    });
  });

  it("commits a valid node when another concurrent node cites an unread source", async () => {
    const before = await snapshot(temp.rigDir);
    const result = await runJob(
      authorOp,
      temp.rigDir,
      { level: "L1" },
      { concurrency: 2 },
      env((ws) => {
        const invalid = ws.read("task.md").includes("Author instance-basics");
        writeLesson(ws, { cite: invalid ? "s-unread" : "s1" });
        writeBridgeQuestions(ws, ["azure"]);
        if (invalid)
          ws.write(
            "sources.json",
            JSON.stringify([
              {
                id: "s-unread",
                via: { type: "web", tool: "fetch", url: "https://docs.aws.amazon.com/unread" },
              },
            ]),
          );
        return [];
      }),
    );
    expect(result).toMatchObject({
      exitCode: 1,
      commits: 1,
      tasks: [
        { id: "author-subnets-and-routing-l1", status: "succeeded" },
        {
          id: "author-instance-basics-l1",
          status: "failed",
          error: { message: expect.stringContaining("source.unrecorded") },
        },
      ],
    });
    const after = await snapshot(temp.rigDir);
    expect(after["nodes/instance-basics/practice.yaml"]).toBe(
      before["nodes/instance-basics/practice.yaml"],
    );
    expect(after["nodes/instance-basics/L1.md"]).toBeUndefined();
    expect(after[`${root}/L1.md`]).toBeDefined();
  });

  it("dry-runs without writes and explains skips and the spending ceiling", async () => {
    const previous = await snapshot(temp.rigDir);
    const result = await dryRunJob(
      authorOp,
      temp.rigDir,
      { level: "L1", tracks: ["networking"] },
      {},
      env(() => {
        throw new Error("dry run invoked the agent");
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, tasks: [{ scope: `node:${node}/L1` }] });
    expect(result.notes).toContain("1 tasks, at most $2.00 at $2.00 per task");
    expect(result.notes.some((line) => line.includes("already written"))).toBe(true);
    expect(await snapshot(temp.rigDir)).toEqual(previous);
    expect((await loadSkill("author", "1.2.0", AUTHOR_SKILLS)).meta.op).toBe("author");
  });

  it("backfills a new bridge once, including one question per concept at this level", async () => {
    const before = await snapshot(temp.rigDir);
    const added = await runJob(
      bridgeAddOp,
      temp.rigDir,
      { bridge: "gcp", label: "Other platform" },
      {},
      env(() => []),
    );
    expect(added).toMatchObject({ exitCode: 0, commits: 1 });
    const input = { level: "L0", bridgesOnly: true };
    const result = await runJob(
      authorOp,
      temp.rigDir,
      input,
      { concurrency: 2 },
      env((ws) => {
        expect(ws.read("context/layer.md")).toContain("hunch");
        writeOverlay(ws, "gcp");
        const bridges = ws.read("task.md").includes("- azure (") ? ["azure", "gcp"] : ["gcp"];
        writeBridgeQuestions(ws, bridges);
        return [];
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 3 });
    const { rig, diagnostics } = await loadRig(await createFsReader(temp.rigDir));
    if (rig === undefined) throw new Error("rig failed to load");
    expect([...diagnostics, ...validateRig(rig)]).toEqual([]);
    expect(
      rig.content.get(node)?.overlays.find(({ bridge }) => bridge === "gcp")?.meta,
    ).toMatchObject({
      status: "draft",
      aliases: ["Familiar term"],
      sources: ["s1"],
    });
    expect(
      phaseStates(rig, rigCoverage(rig), { availableOps: ["author"] }).find(
        ({ id }) => id === "bridge-gcp-l0",
      )?.state,
    ).toBe("done");
    expect(readFileSync(join(temp.rigDir, root, "L0.md"), "utf8")).toBe(before[`${root}/L0.md`]);
    expect(
      await runJob(
        authorOp,
        temp.rigDir,
        input,
        {},
        env(() => {
          throw new Error("unexpected agent run");
        }),
      ),
    ).toMatchObject({ exitCode: 0, commits: 0, tasks: [] });
  });

  it("rejects a rewritten kept overlay and missing bridge questions", async () => {
    const result = await runJob(
      authorOp,
      temp.rigDir,
      args,
      {},
      env((ws) => {
        writeLesson(ws);
        if (ws.call === 0) writeOverlay(ws, "azure");
        if (ws.call >= 2) writeBridgeQuestions(ws, ["azure"]);
        return [];
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1, tasks: [{ attempts: 3 }] });
    const log = parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8"));
    const codes = log.events.flatMap((event) =>
      event.type === "gate_result" ? event.diagnostics.map(({ code }) => code) : [],
    );
    expect(codes).toEqual(
      expect.arrayContaining(["author.overlay.unchanged", "author.bridge.questions"]),
    );
  });

  it("regenerates a reviewed layer and preserves question history and adjacent pools", async () => {
    const node = "vpc-basics";
    const folder = `nodes/${node}`;
    const practiceFile = `${folder}/practice.yaml`;
    const layerFile = join(temp.rigDir, folder, "L0.md");
    writeFileSync(
      layerFile,
      readFileSync(layerFile, "utf8").replace("status: draft", "status: reviewed"),
    );
    await temp.git("commit", "-qam", "review fixture layer");
    const load = async () => (await loadRig(await createFsReader(temp.rigDir))).rig;
    const previous = await load();
    if (previous === undefined) throw new Error("fixture did not load");
    const before = await snapshot(temp.rigDir);
    const plan: string[] = [];
    const result = await runJob(
      authorOp,
      temp.rigDir,
      { node, level: "L0", regenerate: true },
      {},
      {
        ...env((ws) => {
          expect(ws.read("current/L0.md")).toContain("status: reviewed");
          expect(ws.read("task.md")).toContain("cheat-sheet row ids");
          const { items } = parse(ws.read("current/questions.yaml")) as {
            items: ReturnType<typeof authorQuestion>[];
          };
          const region = items.find(({ id }) => id === "q-vpc-region");
          const range = items.find(({ id }) => id === "q-vpc-range");
          if (range === undefined || region === undefined)
            throw new Error("fixture pool did not stage");
          const body = `${authoredBody("s1", { prefix: "fresh" })}\n\n:::cheatsheet\n::row[Short description.]{#r1 term="Term" cite="s1"}\n:::\n`;
          writeLesson(ws, {
            level: "L0",
            body,
            questions: [
              { ...range, tests: "fresh1" },
              { ...region, tests: "fresh2", payload: { ...region.payload, answer: ["b"] } },
              authorQuestion(3, "q-vpc-default-old", "fresh3"),
              authorQuestion(4, "q-author-extra", "fresh3"),
            ],
          });
          expect(existsSync(join(ws.dir, "current/bridge-questions.yaml"))).toBe(false);
          return [];
        }),
        onPlan: (lines) => plan.push(...lines),
      },
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(plan).toContain("1 reviewed layer goes back to draft");
    const current = await load();
    if (current === undefined) throw new Error("regenerated rig did not load");
    expect(validateRig(current, { previous })).toEqual([]);
    const content = current.content.get(node);
    expect(content?.layers[0]?.meta?.status).toBe("draft");
    expect(content?.layers[0]?.contentHash).not.toBe(
      previous.content.get(node)?.layers[0]?.contentHash,
    );
    const pool = content?.practice ?? [];
    expect(pool.find(({ id }) => id === "q-vpc-range")).toMatchObject({
      tests: "fresh1",
      retired: false,
    });
    expect(pool.find(({ id }) => id === "q-vpc-region")).toMatchObject({
      tests: "b2",
      retired: true,
    });
    expect(pool.some(({ id }) => id === "q-vpc-default-old-2")).toBe(true);
    const unrelated = before[practiceFile]?.split("  - id: q-vpc-local-route")[1];
    if (unrelated === undefined) throw new Error("fixture adjacent pools are missing");
    const after = await snapshot(temp.rigDir);
    expect(after[practiceFile]).toContain(unrelated);
    expect(after[`${folder}/bridges/azure.md`]).toBe(before[`${folder}/bridges/azure.md`]);
    const event = parseJobLog(
      readFileSync(jobLogPath(dirs.jobsDir, result.jobId), "utf8"),
    ).events.find(({ type }) => type === "ids_assigned");
    expect(event).toMatchObject({
      practice: {
        kept: ["q-vpc-range"],
        retired: ["q-vpc-region"],
        added: ["q-vpc-region-2", "q-vpc-default-old-2", "q-author-extra"],
      },
    });
    expect(
      (
        await runJob(
          revertOp,
          temp.rigDir,
          { job: result.jobId },
          {},
          env(() => []),
        )
      ).exitCode,
    ).toBe(0);
    expect(await snapshot(temp.rigDir)).toEqual(before);
  });

  it("regenerates bridge overlays while keeping unchanged bridge question ids", async () => {
    const node = "vpc-basics";
    const result = await runJob(
      authorOp,
      temp.rigDir,
      { node, level: "L0", bridgesOnly: true, regenerate: true },
      {},
      env((ws) => {
        expect(ws.read("current/bridges/azure.md")).toContain("::map");
        writeOverlay(ws, "azure");
        ws.write("out/bridge-questions.yaml", ws.read("current/bridge-questions.yaml"));
        return [];
      }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    const changed = await temp.git("show", "--format=", "--name-only", "HEAD");
    expect(changed.split(/\r?\n/).filter(Boolean)).toEqual([
      expect.stringContaining(`nodes/${node}/bridges/azure.md`),
    ]);
    expect(result.tasks[0]?.notes?.join("\n")).toContain("kept q-vpc-azure-vnet");
  });
});
