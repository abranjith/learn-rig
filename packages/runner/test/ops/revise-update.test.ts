// @module-tag git
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ChangeSet,
  courseUpdate,
  loadRig,
  type ReviseArgs,
  type Rig,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { agreedNames } from "../../src/designer/open-web.js";
import { reviseOp } from "../../src/ops/revise.js";
import { runJob } from "../../src/pipeline/job.js";
import { SKILLS_DIR } from "../helpers/designer.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  testEnv,
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../helpers/test-ops.js";
import { commitUpdate } from "../helpers/update.js";
import { fakeWeb } from "../helpers/web.js";

/** `revise` on an approved course with the open web: a researched update (FEAT-030). */

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
  dirs = await makeJobDirs();
  const path = join(temp.rigDir, "rig.yaml");
  writeFileSync(path, readFileSync(path, "utf8").replace(/^contract: .*$/m, "contract: ^1.4.0"));
  await temp.git("commit", "-qam", "raise the range");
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
const pending = () =>
  (
    parse(readFileSync(join(temp.rigDir, "curriculum.yaml"), "utf8")) as {
      pendingChangeSet?: ChangeSet;
    }
  ).pendingChangeSet;
const files = async () =>
  (await temp.git("show", "--name-only", "--format=", "HEAD")).trim().split("\n");

function revise(
  texts: string | readonly string[],
  args: Partial<ReviseArgs> = {},
  extra: (ws: Workspace) => void = () => {},
) {
  const list = typeof texts === "string" ? [texts] : texts;
  const adapter = workspaceAgent((ws) => {
    ws.write("change-set.yaml", list[Math.min(ws.call, list.length - 1)] as string);
    extra(ws);
    return [usageEvent(0.1)];
  });
  const run = async () =>
    runJob(
      reviseOp,
      temp.rigDir,
      {
        note: "Add storage.",
        ...(args.noResearch === true
          ? {}
          : await agreedNames(await rig(), { for: "outline" }, args.keepPrivate)),
        ...args,
      },
      {},
      testEnv(temp, dirs, {
        adapter,
        skillsDir: SKILLS_DIR,
        ...fakeWeb().env,
        registry: {
          "aws-docs": {
            type: "mcp",
            readTools: [],
            addedAt: "2026-12-12T00:00:00.000Z",
            server: { id: "aws-docs", transport: "stdio", command: "x", args: [], env: {} },
          },
        },
      }),
    );
  return { adapter, run };
}
const parts = (set = pending()) =>
  (set?.changes ?? []).flatMap((change) =>
    change.type === "add-phase"
      ? [
          [
            change.phase.op,
            change.phase.args.level ?? change.phase.args.what,
            change.phase.args.tracks,
          ],
        ]
      : [],
  );

const STORAGE = `changes:
  - type: add-track
    afterTrack: c1
    track:
      id: storage
      title: Storage
      summary: Where data lives.
      nodes:
        - { id: storage-overview, title: Storage at a glance, role: overview }
        - { id: buckets, title: Buckets, summary: Files by name. }
        - { id: storage-boss, title: Storage review, role: boss, requires: [buckets] }
`;

describe("revise prepares a researched update", { timeout: 90_000 }, () => {
  it("a new chapter gets its parts, and waits for sources", async () => {
    const { adapter, run } = revise(`${STORAGE}leftOut:
  - { title: Tapes, why: You will hardly meet them. }
`);
    const result = await run();
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(await files()).toEqual(["curriculum.yaml"]);
    const set = pending();
    expect(set).toMatchObject({
      note: "Add storage.",
      changes: [{ type: "add-track", afterTrack: "networking", track: { id: "storage" } }, {}],
      sources: [],
      leftOut: [{ title: "Tapes" }],
    });
    expect(set).not.toHaveProperty("sites");
    // `l0-all` writes the first lessons of every chapter already.
    expect(parts()).toEqual([["assess", "scenarios", ["storage"]]]);
    const after = await rig();
    expect(validateRig(after).filter(({ severity }) => severity === "error")).toEqual([]);
    expect(courseUpdate(after)?.attention.map(({ node }) => node)).toEqual([
      "storage-overview",
      "buckets",
    ]);
    const [call] = adapter.calls;
    expect(call?.profile.web).toMatchObject({ open: true, search: true });
    expect(call?.profile.mcpServers).toEqual([]);
    expect(call?.prompt).toContain("Mode: approved, with research.");
  });

  it("gives the run only the outline, the note and the references", async () => {
    const seen: Record<string, boolean> = {};
    const { run } = revise(STORAGE, {}, (ws) => {
      for (const file of [
        "note.md",
        "outline.yaml",
        "reference/format.md",
        "start-pages.md",
        "rig.yaml",
        "curriculum.yaml",
        "interview.json",
        "proposals",
        "reference/kinds.md",
      ]) {
        seen[file] = existsSync(join(ws.dir, file));
      }
    });
    await run();
    expect(Object.keys(seen).filter((file) => seen[file])).toEqual([
      "note.md",
      "outline.yaml",
      "reference/format.md",
      "start-pages.md",
    ]);
  });

  it("a topic in a chapter that a part covers needs no new part", async () => {
    const { run } = revise(
      "changes: [{ type: add, track: c1, node: { id: dns, title: Names, summary: Finding hosts. } }]\n",
    );
    expect((await run()).status).toBe("succeeded");
    expect(parts()).toEqual([]);
    expect(pending()?.changes).toHaveLength(1);
  });

  it("depths alone are an update", async () => {
    const { run } = revise("depths: [{ chapter: c2, depth: L1 }]\n");
    const result = await run();
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(parts()).toEqual([["author", "L1", ["compute"]]]);
    expect(pending()?.changes).toHaveLength(1);
  });

  it("deepens a new chapter under the id learn-rig gave it, and an old one", async () => {
    // `compute` exists, so the new chapter gets another id.
    const { run } = revise(
      `${STORAGE.replace("id: storage\n", "id: compute\n")}depths:
  - { chapter: compute, depth: L1 }
  - { chapter: c2, depth: L1 }
`,
    );
    const result = await run();
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(parts()[0]).toEqual(["author", "L1", ["compute-2", "compute"]]);
  });

  it("takes a removed topic out of the prerequisites the run can't see", async () => {
    const { adapter, run } = revise("changes: [{ type: retire, id: t2 }]\n");
    const result = await run();
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(adapter.calls).toHaveLength(1);
    expect(pending()?.changes).toEqual([
      { type: "retire", id: "vpc-basics" },
      { type: "requires", id: "subnets-and-routing", requires: [] },
      { type: "requires", id: "instance-basics", requires: [] },
    ]);
  });

  it.each([
    ["a part", "changes: [{ type: add-phase, phase: { id: x } }]\n", "designer.changeSet.field"],
    ["sources", `${STORAGE}sources: []\n`, "designer.changeSet.field"],
    ["sites", `${STORAGE}sites: [example.org]\n`, "designer.changeSet.field"],
    ["an unknown topic", "changes: [{ type: retire, id: t77 }]\n", "designer.handle.unknown"],
    ["an empty file", "{}\n", "designer.changeSet.missing"],
    [
      "a depth that is there",
      "depths: [{ chapter: c1, depth: L1 }]\n",
      "designer.changeSet.missing",
    ],
    ["a bad left-out entry", `${STORAGE}leftOut: [Tapes]\n`, "leftOut"],
  ])("sends back %s, and takes the correction", async (_name, wrong, code) => {
    const { adapter, run } = revise([wrong, STORAGE]);
    const result = await run();
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 2 }] });
    expect(adapter.calls[1]?.prompt).toContain(code);
    expect(pending()?.changes[0]).toMatchObject({ type: "add-track" });
  });

  it("refuses any other file, also a kind proposal", async () => {
    const { adapter, run } = revise(STORAGE, {}, (ws) => {
      if (ws.call === 0) {
        ws.write("rig.yaml", "title: x\n");
        ws.write("outline.yaml", "title: x\n");
      }
    });
    expect((await run()).status).toBe("succeeded");
    const prompt = adapter.calls[1]?.prompt;
    expect(prompt).toMatch(/write\.outside-scope\] outline\.yaml/);
    expect(prompt).toMatch(/write\.outside-scope\] rig\.yaml/);
    expect(await files()).toEqual(["curriculum.yaml"]);
  });

  it("a second note keeps the sources of topics that stay, and drops the others' sites", async () => {
    await commitUpdate(temp);
    const { run } = revise(
      `changes:
  - type: add-track
    afterTrack: c1
    track:
      id: c3
      title: Security
      nodes:
        - { id: t8, title: Security at a glance, role: overview }
        - { id: security-basics, title: The basics, summary: Start here. }
        - { id: t10, title: Security review, role: boss }
depths: [{ chapter: c2, depth: L1 }]
`,
      { note: "Without policies." },
    );
    const before = pending()?.sources ?? [];
    const result = await run();
    expect(result.tasks[0]?.error).toBeUndefined();
    const set = pending();
    expect(set?.note).toBe("Without policies.");
    expect(set?.sources).toEqual(before.filter(({ node }) => node !== "identity-policies"));
    // Only the policies page was on owasp.org.
    expect(set).not.toHaveProperty("sites");
    // What the run could not see comes back for topics it kept.
    expect(set?.changes[0]).toMatchObject({
      track: {
        id: "security",
        summary: "Who may do what, and how you prove it.",
        nodes: [{ id: "security-overview", summary: expect.any(String) }, {}, {}],
      },
    });
  });

  it("refuses a course on an older range, and says what raises it", async () => {
    const path = join(temp.rigDir, "rig.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("^1.4.0", "^1.3.0"));
    await temp.git("commit", "-qam", "lower the range");
    const { adapter, run } = revise(STORAGE);
    await expect(run()).rejects.toMatchObject({
      exitCode: 2,
      message: expect.stringContaining("contract range `^1.4.0`"),
    });
    expect(adapter.calls).toHaveLength(0);
  });
});

describe("revise --no-research on an approved course", { timeout: 90_000 }, () => {
  it("uses the course's own files and sources, and never the open web", async () => {
    const staged: string[] = [];
    const { adapter, run } = revise(
      `changes:
  - { type: retire, id: subnets-and-routing }
  - { type: requires, id: networking-boss, requires: [vpc-basics] }
depths: [{ chapter: compute, depth: L1 }]
`,
      { noResearch: true },
      (ws) => {
        for (const file of ["rig.yaml", "curriculum.yaml", "interview.json", "outline.yaml"]) {
          if (existsSync(join(ws.dir, file))) staged.push(file);
        }
      },
    );
    const result = await run();
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(staged).toEqual(["rig.yaml", "curriculum.yaml", "interview.json"]);
    expect(adapter.calls[0]?.profile.web.open).toBe(false);
    expect(adapter.calls[0]?.profile.mcpServers).toHaveLength(1);
    expect(parts()).toEqual([["author", "L1", ["compute"]]]);
    // Without a search there is nothing to wait for.
    expect(pending()).not.toHaveProperty("sources");
  });

  it.each([
    ["a part", "changes: [{ type: add-phase, phase: { id: x } }]\n", "designer.changeSet.field"],
    ["a wrong depth", "depths: [{ chapter: compute, depth: L9 }]\n", "from L0 to L1"],
    ["an unknown chapter", "depths: [{ chapter: nope, depth: L1 }]\n", "designer.handle.unknown"],
  ])("sends back %s", async (_name, wrong, message) => {
    const { adapter, run } = revise([wrong, "depths: [{ chapter: compute, depth: L1 }]\n"], {
      noResearch: true,
    });
    expect((await run()).status).toBe("succeeded");
    expect(adapter.calls[1]?.prompt).toContain(message);
  });
});
