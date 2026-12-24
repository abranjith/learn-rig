// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ChangeSet,
  loadRig,
  type ResearchArgs,
  type Rig,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { AgentAdapter } from "../../src/agent/adapter.js";
import { agreedNames } from "../../src/designer/open-web.js";
import { researchOp } from "../../src/ops/research.js";
import { runJob } from "../../src/pipeline/job.js";
import { SKILLS_DIR } from "../helpers/designer.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, testEnv, usageEvent } from "../helpers/test-ops.js";
import { commitUpdate, UPDATE } from "../helpers/update.js";
import {
  type FakeWeb,
  fakeWeb,
  goodPages,
  matchNotes,
  propose,
  researchAgent,
  type StagedTopic,
  topicsIn,
} from "../helpers/web.js";

/** `research --pending`: sources for the changes that wait for approval (FEAT-030). */

/** The waiting update before anyone looked for its sources. */
const BARE = `${UPDATE.slice(0, UPDATE.indexOf("  sources:\n"))}  sources: []\n`;

let temp: TempRig;
let dirs: JobDirs;
let web: FakeWeb;
let notes: string;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
  dirs = await makeJobDirs();
  web = fakeWeb();
  notes = temp.root;
  writeFileSync(join(notes, "week-1.md"), "What I tried.\n");
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

async function rig(): Promise<Rig> {
  const loaded = await loadRig(await createFsReader(temp.rigDir));
  if (loaded.rig === undefined) throw new Error("the rig does not load");
  return loaded.rig;
}
const added = { addedAt: "2026-12-12T00:00:00.000Z" };
async function run(adapter: AgentAdapter, args: Partial<ResearchArgs> = {}, concurrency = 1) {
  const agreed =
    args.mode === "notes"
      ? {}
      : await agreedNames(
          await rig(),
          { for: "sources", pending: true, chapters: args.tracks },
          args.keepPrivate,
        );
  return runJob(
    researchOp,
    temp.rigDir,
    { pending: true, ...agreed, ...args },
    { concurrency },
    testEnv(temp, dirs, {
      adapter,
      skillsDir: SKILLS_DIR,
      ...web.env,
      registry: {
        "aws-docs": {
          type: "mcp",
          readTools: [],
          ...added,
          server: { id: "aws-docs", transport: "stdio", command: "x", args: [], env: {} },
        },
        "my-notes": { type: "local", root: notes, ...added },
      },
    }),
  );
}
const pending = () =>
  (
    parse(readFileSync(join(temp.rigDir, "curriculum.yaml"), "utf8")) as {
      pendingChangeSet: ChangeSet;
    }
  ).pendingChangeSet;
const urls = () =>
  Object.fromEntries(
    (pending().sources ?? []).map(({ node, planned }) => [
      node,
      planned.map(({ via }) => (via.type === "web" ? via.url : `${via.type} ${via.source}`)),
    ]),
  );
const TOPICS = ["security-overview", "identity-policies", "instance-basics"];

describe("research for waiting changes", { timeout: 90_000 }, () => {
  it.each([1, 2])("saves every chapter in the update (concurrency %i)", async (concurrency) => {
    await commitUpdate(temp, BARE);
    const before = await temp.git("ls-tree", "-r", "HEAD", temp.rigDir);
    const adapter = researchAgent(web);
    const result = await run(adapter, {}, concurrency);
    expect(result).toMatchObject({ status: "succeeded", commits: 2 });
    expect(result.tasks.map(({ id }) => id).sort()).toEqual(["compute", "security"]);
    expect(urls()).toEqual(Object.fromEntries(TOPICS.map((id) => [id, goodPages(id)])));
    // In outline order, whichever chapter was first.
    expect(pending().sources?.map(({ node }) => node)).toEqual(TOPICS);
    expect(pending().sites).toEqual(["one.example.org", "two.example.com"]);
    const lines = (text: string) => text.split("\n").filter((line) => !/curriculum/.test(line));
    expect(lines(await temp.git("ls-tree", "-r", "HEAD", temp.rigDir))).toEqual(lines(before));
    expect(validateRig(await rig()).filter(({ severity }) => severity === "error")).toEqual([]);
    // Nothing is left to do.
    const again = await run(adapter);
    expect(again).toMatchObject({ status: "succeeded", commits: 0 });
  });

  it("a chapter that fails leaves the other's sources", async () => {
    await commitUpdate(temp, BARE);
    const result = await run(
      researchAgent(web, (ws, topics) => {
        if (!topics.some(({ id }) => id === "instance-basics")) return undefined;
        propose(web, ws, "instance-basics", ["https://one.example.org/missing"]);
        return [usageEvent(0.1)];
      }),
    );
    expect(result).toMatchObject({ status: "failed", exitCode: 1, commits: 1 });
    expect(result.tasks.find(({ id }) => id === "compute")?.error?.code).toBe("no_sources");
    expect(Object.keys(urls())).toEqual(["security-overview", "identity-policies"]);
  });

  it("saves a chapter whose other topic stays without a source, with a warning", async () => {
    await commitUpdate(temp, BARE);
    const adapter = researchAgent(web, (ws, topics) => {
      for (const { id } of topics)
        propose(web, ws, id, id === "identity-policies" ? [] : goodPages(id));
      return [usageEvent(0.1)];
    });
    const result = await run(adapter, { tracks: ["security"] });
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 3 }] });
    expect(Object.keys(urls())).toEqual(["security-overview"]);
    expect(adapter.calls[1]?.prompt).toMatch(/research\.topic\.short\].*the topic `t\d+` needs 2/);
  });

  it("shows a deeper topic the pages it has, and asks for one more", async () => {
    await commitUpdate(temp, BARE);
    let topic: StagedTopic | undefined;
    const web1 = goodPages("instance-basics").slice(0, 1);
    await run(
      researchAgent(web, (ws, topics) => {
        topic ??= topics[0];
        // A page the topic has already is not added twice.
        propose(web, ws, "instance-basics", [
          ...(topic?.alreadyHas ?? []).map(({ url }) => url),
          ...web1,
        ]);
        return [usageEvent(0.1)];
      }),
      { tracks: ["compute"] },
    );
    const course = (await rig()).content.get("instance-basics")?.planned ?? [];
    expect(topic?.alreadyHas).toHaveLength(course.filter(({ via }) => via.type === "web").length);
    expect(topic?.pagesNeeded).toBeGreaterThan(0);
    expect(urls()["instance-basics"]).toEqual(web1);
  });

  it("done again for one chapter: replaces only its pages, and drops a site no page uses", async () => {
    await commitUpdate(temp);
    const before = urls();
    expect(pending().sites).toEqual(["owasp.org"]);
    const result = await run(
      researchAgent(web, (ws, topics) => {
        for (const { id } of topics)
          propose(web, ws, id, [`https://moved.example.org/moved/${id}`]);
        return [usageEvent(0.1)];
      }),
      { tracks: ["security"], redo: true },
    );
    expect(result.status).toBe("succeeded");
    expect(urls()).toEqual({
      "security-overview": ["https://moved.example.net/moved/security-overview"],
      "identity-policies": ["https://moved.example.net/moved/identity-policies"],
      "instance-basics": before["instance-basics"],
    });
    // The site is the one the address led to.
    expect(pending().sites).toEqual(["moved.example.net"]);
  });

  it("refuses an avoided site", async () => {
    await commitUpdate(temp, BARE);
    await run(
      researchAgent(web, (ws, topics) => {
        for (const { id } of topics) {
          propose(web, ws, id, ["https://forum.example.com/thread", ...goodPages(id)]);
        }
        return [usageEvent(0.1)];
      }),
    );
    expect(web.checked).not.toContain("https://forum.example.com/thread");
    expect(JSON.stringify(pending())).not.toContain("forum.example.com");
  });

  it("doesn't search for topics whose names are kept private", async () => {
    await commitUpdate(temp, BARE);
    const asked: string[] = [];
    const adapter = researchAgent(web, (ws) => {
      asked.push(ws.read("topics.json"));
      return undefined;
    });
    const result = await run(adapter, { keepPrivate: ["compute", "identity-policies"] });
    expect(result.tasks.map(({ id }) => id)).toEqual(["security"]);
    expect(asked.join()).not.toMatch(/Identity policies|EC2/);
    expect(Object.keys(urls())).toEqual(["security-overview"]);
  });

  it("the notes step adds only notes, without any web access", async () => {
    await commitUpdate(temp, BARE);
    const path = join(temp.rigDir, "rig.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("local: []", "local: [my-notes]"));
    await temp.git("commit", "-qam", "add notes");
    await run(researchAgent(web), { tracks: ["security"] });
    const asked: string[] = [];
    const adapter = researchAgent(web, (ws) => {
      asked.push(...topicsIn(ws).map(({ id }) => id));
      return matchNotes(ws, ["identity-policies", "instance-basics"]);
    });
    const result = await run(adapter, { mode: "notes" });
    expect(result.tasks.map(({ error }) => error)).toEqual([undefined, undefined]);
    expect(asked.sort()).toEqual([...TOPICS].sort());
    expect(urls()).toEqual({
      "security-overview": goodPages("security-overview"),
      "identity-policies": [...goodPages("identity-policies"), "local my-notes"],
      "instance-basics": ["local my-notes"],
    });
    for (const { profile } of adapter.calls) {
      expect(profile.web).toMatchObject({ fetchDomains: [], search: false, open: false });
      expect(profile.localSources).toHaveLength(1);
    }
  });
});

describe("research --pending refuses", { timeout: 60_000 }, () => {
  it("a course without waiting changes", async () => {
    const adapter = researchAgent(web);
    await expect(run(adapter)).rejects.toMatchObject({
      exitCode: 3,
      message: "there are no waiting changes to research; run rig revise first",
    });
    expect(adapter.calls).toHaveLength(0);
  });

  it("an unknown chapter, and one with nothing to research is no work", async () => {
    await commitUpdate(temp, BARE);
    await expect(run(researchAgent(web), { tracks: ["nope"] })).rejects.toMatchObject({
      exitCode: 2,
      message: expect.stringMatching(/no chapter `nope`.*security/),
    });
    expect(await run(researchAgent(web), { tracks: ["networking"] })).toMatchObject({ commits: 0 });
  });
});
