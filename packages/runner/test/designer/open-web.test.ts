// @module-tag git
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, type Rig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  agreedNames,
  buildOpenWebOutline,
  KEPT_PRIVATE,
  mapHandles,
  withHandles,
} from "../../src/designer/open-web.js";
import { researchOp } from "../../src/ops/research.js";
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

let temp: TempRig;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
});
afterEach(() => temp.cleanup());

async function rig(): Promise<Rig> {
  const loaded = await loadRig(await createFsReader(temp.rigDir));
  if (loaded.rig === undefined) throw new Error("the rig does not load");
  return loaded.rig;
}
/** The course without anything that points to a private source. */
function publicly(course: Rig): Rig {
  const { sourcePolicy } = course.manifest;
  const isWeb = ({ via }: { via: { type: string } }) => via.type === "web";
  return {
    ...course,
    manifest: { ...course.manifest, sourcePolicy: { ...sourcePolicy, mcp: [], local: [] } },
    content: new Map(
      [...course.content].map(([id, node]) => [
        id,
        { ...node, sources: node.sources.filter(isWeb), planned: node.planned.filter(isWeb) },
      ]),
    ),
  };
}

describe("buildOpenWebOutline", () => {
  it("describes a course that holds nothing private in full, by handle", async () => {
    const { outline, text } = buildOpenWebOutline({ rig: publicly(await rig()) });
    expect(outline).toMatchObject({
      title: "AWS architecture",
      persona: expect.stringContaining("software engineer"),
      comparisons: [{ id: "b1", familiar: "Microsoft Azure networking and compute services" }],
      depths: [{ id: "L0", label: "Overview", guidance: expect.any(String) }, { id: "L1" }],
      allowedSites: ["docs.aws.amazon.com", "learn.microsoft.com"],
    });
    expect(outline.chapters.map(({ id, title, depths }) => [id, title, depths])).toEqual([
      ["c1", "Networking", ["L0", "L1"]],
      ["c2", "Compute", ["L0"]],
    ]);
    expect(outline.chapters[0]?.topics).toMatchObject([
      { id: "t1", role: "overview" },
      { id: "t2", summary: expect.any(String), requires: ["t1"] },
      { id: "t3", requires: ["t2"] },
      { id: "t4", role: "boss" },
    ]);
    expect(outline.pages.length).toBeGreaterThan(0);
    expect(outline).not.toHaveProperty("waiting");
    expect(parse(text)).toEqual(JSON.parse(JSON.stringify(outline)));
    expect(text).not.toMatch(/vpc-basics|aws-mini|72b1b4b8|nat-gateways/);
  });

  it("leaves out what may come from private sources", async () => {
    const { outline } = buildOpenWebOutline({ rig: await rig() });
    expect(outline).toMatchObject({ title: "AWS architecture", goal: expect.any(String) });
    expect(outline).not.toHaveProperty("persona");
    expect(JSON.stringify(outline)).not.toMatch(/summary|guidance|requires/);
    expect(outline.pages.map(({ url }) => url)).toContain("https://www.example.org/notes/subnets");
  });

  it("hides a private name, and a private chapter with its topics and pages", async () => {
    const { outline } = buildOpenWebOutline({
      rig: await rig(),
      keepPrivate: ["aws-mini", "networking", "instance-basics", "l1"],
    });
    expect(outline.title).toBe(KEPT_PRIVATE);
    expect(outline.depths.map(({ label }) => label)).toEqual(["Overview", KEPT_PRIVATE]);
    expect(outline.chapters[0]).toMatchObject({ title: KEPT_PRIVATE });
    expect(outline.chapters[0]?.topics.map(({ title }) => title)).toEqual(
      Array(4).fill(KEPT_PRIVATE),
    );
    expect(outline.chapters[1]?.topics.map(({ title }) => title)).toEqual([
      "Compute at a glance",
      KEPT_PRIVATE,
      "Compute review",
    ]);
    expect(outline.pages).toEqual([]);
  });

  it("shows waiting changes in the same form", async () => {
    await commitUpdate(temp);
    const course = await rig();
    const { waiting } = buildOpenWebOutline({ rig: publicly(course) }).outline;
    expect(waiting).toMatchObject({
      changes: [
        {
          type: "add-track",
          afterTrack: "c1",
          track: { id: "c3", title: "Security", nodes: [{}, { requires: ["t8"] }, {}] },
        },
      ],
      depths: [
        { chapter: "c2", depth: "L1" },
        { chapter: "c3", depth: "L1" },
      ],
      leftOut: [{ title: "Incident response" }],
    });
    expect(waiting?.pages).toHaveLength(5);
    const hidden = buildOpenWebOutline({ rig: course, keepPrivate: ["security"] }).outline;
    const text = JSON.stringify(hidden.waiting);
    expect(text).not.toMatch(/Security|Identity|iam|leftOut|summary|requires/i);
    expect(hidden.waiting?.pages).toHaveLength(1);
  });

  it("shows every other kind of waiting change", async () => {
    const course = await rig();
    const pendingChangeSet = {
      note: "SECRET-EARLIER-NOTE",
      changes: [
        { type: "add", track: "compute", after: "instance-basics", node: { id: "x", title: "X" } },
        { type: "rename", id: "vpc-basics", newId: "networks", title: "Networks" },
        { type: "retire", id: "subnets-and-routing" },
        { type: "retire", id: "networking" },
        { type: "move", id: "instance-basics", toTrack: "networking", after: "networks" },
        { type: "reorder", track: "compute", order: ["compute-overview", "x", "compute-boss"] },
        { type: "requires", id: "x", requires: ["compute-overview"] },
      ].map((change) =>
        change.type === "add"
          ? { ...change, node: { role: "concept", requires: [], ...change.node } }
          : change,
      ),
    };
    const at = { ...course, curriculum: { ...course.curriculum, pendingChangeSet } } as Rig;
    const { outline, table } = buildOpenWebOutline({ rig: publicly(at) });
    const x = table.handleOf("topic", "x");
    const networks = table.handleOf("topic", "networks");
    expect(outline.waiting?.changes).toEqual([
      { type: "add", track: "c2", after: "t6", node: { id: x, title: "X" } },
      { type: "rename", id: "t2", newId: networks, title: "Networks" },
      { type: "retire", id: "t3" },
      { type: "retire", id: "c1" },
      { type: "move", id: "t6", toTrack: "c1", after: networks },
      { type: "reorder", track: "c2", order: ["t5", x, "t7"] },
      { type: "requires", id: x, requires: ["t5"] },
    ]);
    expect(JSON.stringify(outline)).not.toContain("SECRET-EARLIER-NOTE");
    const last = buildOpenWebOutline({ rig: at }).outline.waiting?.changes.at(-1);
    expect(last).toMatchObject({ requires: KEPT_PRIVATE });
  });
});

describe("mapHandles", () => {
  const map = async (changes: unknown[], depths: unknown[] = []) => {
    const course = await rig();
    const { table } = buildOpenWebOutline({ rig: course });
    return mapHandles({ changes, depths }, table, course);
  };

  it("turns every kind of change back into the course's ids", async () => {
    const { changes, depths, diagnostics } = await map(
      [
        {
          type: "add-track",
          afterTrack: "c1",
          track: {
            id: "storage",
            title: "Storage",
            nodes: [
              { id: "storage-overview", title: "Storage at a glance", role: "overview" },
              { id: "storage-boss", title: "Review", role: "boss", requires: ["storage-overview"] },
            ],
          },
        },
        {
          type: "add",
          track: "c1",
          after: "t3",
          node: { id: "nat-gateways", title: "Gateways", summary: "Out.", requires: ["t2"] },
        },
        { type: "rename", id: "t2", newId: "networks", title: "Networks" },
        { type: "requires", id: "t2", requires: ["t1"] },
        { type: "move", id: "t6", toTrack: "storage", after: "storage-overview" },
        { type: "reorder", track: "c2", order: ["t5", "t7"] },
        { type: "retire", id: "t3" },
        { type: "retire", id: "c2" },
      ],
      [
        { chapter: "c1", depth: "L1" },
        { chapter: "storage", depth: "L0" },
      ],
    );
    expect(diagnostics).toEqual([]);
    expect(changes).toMatchObject([
      { afterTrack: "networking", track: { id: "storage" } },
      // An id of a removed topic is never used again.
      {
        track: "networking",
        after: "subnets-and-routing",
        node: { id: "nat-gateways-2", requires: ["vpc-basics"] },
      },
      { id: "vpc-basics", newId: "networks" },
      // The old handle means the renamed topic from here on.
      { id: "networks", requires: ["networking-overview"] },
      { id: "instance-basics", toTrack: "storage", after: "storage-overview" },
      { track: "compute", order: ["compute-overview", "compute-boss"] },
      { id: "subnets-and-routing" },
      { id: "compute" },
    ]);
    expect(depths).toEqual([
      { track: "networking", level: "L1" },
      { track: "storage", level: "L0" },
    ]);
  });

  it("a new id that a topic has already doesn't change what is meant", async () => {
    const { changes } = await map([
      { type: "add", track: "c2", node: { id: "vpc-basics", title: "Again", summary: "x" } },
      { type: "requires", id: "t6", requires: ["vpc-basics", "t2"] },
    ]);
    expect(changes).toMatchObject([
      { node: { id: "vpc-basics-2" } },
      { requires: ["vpc-basics-2", "vpc-basics"] },
    ]);
  });

  it.each<[string, unknown[], unknown[], string, string]>([
    [
      "an unknown handle",
      [{ type: "retire", id: "t99" }],
      [],
      "designer.handle.unknown",
      "changes[0].id",
    ],
    // A guessed course id must not work, or the run could learn which ones exist.
    [
      "a course id",
      [{ type: "retire", id: "vpc-basics" }],
      [],
      "designer.handle.unknown",
      "changes[0].id",
    ],
    [
      "a handle of another kind",
      [{ type: "move", id: "t2", toTrack: "t3" }],
      [],
      "designer.handle.unknown",
      "changes[0].toTrack",
    ],
    [
      "a handle for something new",
      [{ type: "add", track: "c1", node: { id: "t44", title: "X" } }],
      [],
      "designer.handle.unknown",
      "changes[0].node.id",
    ],
    [
      "an unknown chapter to deepen",
      [],
      [{ chapter: "c9", depth: "L1" }],
      "designer.handle.unknown",
      "depths[0].chapter",
    ],
    [
      "a depth the course lacks",
      [],
      [{ chapter: "c1", depth: "L7" }],
      "designer.handle.unknown",
      "depths[0].depth",
    ],
    ["an entry that is no depth", [], ["c1"], "designer.handle.unknown", "depths[0].depth"],
    [
      "a part",
      [{ type: "add-phase", phase: {} }],
      [],
      "designer.changeSet.field",
      "changes[0].type",
    ],
    ["a change that is no mapping", ["retire t2"], [], "designer.changeSet.field", "changes[0]"],
    ["an unknown type", [{ type: "explode" }], [], "designer.changeSet.field", "changes[0].type"],
    [
      "an unknown key",
      [{ type: "retire", id: "t2", why: "x" }],
      [],
      "designer.changeSet.field",
      "changes[0]",
    ],
    [
      "the placeholder as a title",
      [{ type: "add", track: "c1", node: { id: "x", title: KEPT_PRIVATE } }],
      [],
      "designer.changeSet.field",
      "changes[0].node.title",
    ],
  ])("refuses %s", async (_name, changes, depths, code, field) => {
    const mapped = await map(changes, depths);
    expect(mapped.diagnostics[0]).toMatchObject({ code, field, file: "change-set.yaml" });
    expect(mapped.changes).toEqual([]);
    expect(mapped.depths).toEqual([]);
  });

  it("gives a chapter taken over from the waiting changes back what the run couldn't see", async () => {
    await commitUpdate(temp);
    const course = await rig();
    const { outline, table } = buildOpenWebOutline({ rig: course, keepPrivate: ["security"] });
    const again = outline.waiting?.changes ?? [];
    const { changes, diagnostics } = mapHandles({ changes: again }, table, course);
    expect(diagnostics).toEqual([]);
    expect(changes).toEqual(course.curriculum?.pendingChangeSet?.changes.slice(0, 1));
    // Something that only waits can't be referred to before it is added again.
    const topic = table.handleOf("topic", "identity-policies");
    const bad = mapHandles({ changes: [{ type: "retire", id: topic }] }, table, course);
    expect(bad.diagnostics[0]?.message).toContain("only waits for approval");
  });
});

it("problems name the course's topics by handle", async () => {
  const { table } = buildOpenWebOutline({ rig: await rig() });
  const problem = {
    code: "x",
    severity: "error" as const,
    file: "nodes/vpc-basics/sources.yaml",
    field: "planned",
    message: "`compute` and `vpc-basics` clash with `something-new`",
  };
  expect(withHandles([problem], table)).toEqual([
    {
      ...problem,
      file: "nodes/t2/sources.yaml",
      message: "`c2` and `t2` clash with `something-new`",
    },
  ]);
});

describe("what an open run gets", { timeout: 90_000 }, () => {
  const MARKER = /SECRET-[A-Z]+/g;
  let dirs: JobDirs;
  beforeEach(async () => {
    dirs = await makeJobDirs();
  });
  afterEach(() => dirs.cleanup());

  /** Puts a marker into every place that may not reach an open run. */
  async function plant(): Promise<void> {
    await commitUpdate(temp);
    const edit = (file: string, ...edits: [RegExp, string][]) => {
      const path = join(temp.rigDir, file);
      let text = readFileSync(path, "utf8");
      for (const [from, to] of edits) {
        expect(text, `${file} ${from}`).toMatch(from);
        text = text.replace(from, to);
      }
      writeFileSync(path, text);
    };
    edit(
      "rig.yaml",
      [/persona: .*/, "persona: SECRET-PERSONA"],
      [/guidance: .*/, "guidance: SECRET-GUIDANCE"],
      [/description: .*/, "description: SECRET-DESCRIPTION"],
      [/voice: .*/, "voice: SECRET-VOICE"],
    );
    edit(
      "curriculum.yaml",
      [/summary: Private networks.*/, "summary: SECRET-CHAPTER"],
      [/summary: Your own isolated.*/, "summary: SECRET-SUMMARY"],
      [/summary: How a request is.*/, "summary: SECRET-WAITING"],
      [/note: Add a chapter.*/, "note: SECRET-NOTE"],
      [/why: It needs an organization.*/, "why: SECRET-LEFTOUT"],
    );
    edit("nodes/vpc-basics/L0.md", [/\n([A-Z][a-z]+ )/, "\n$1SECRET-LESSON "]);
    const sources = "nodes/vpc-basics/sources.yaml";
    edit(sources, [/title: Configure route tables/, "title: SECRET-TITLE"]);
    edit(sources, [/why: Explains the local route/, "why: SECRET-REASON"]);
    await temp.git("commit", "-qam", "plant");
  }

  it.each(["revise", "research"])(
    "%s never gets private text or a course id, also on a retry",
    async (which) => {
      await plant();
      const seen: string[] = [];
      const adapter = workspaceAgent((ws: Workspace) => {
        for (const entry of readdirSync(ws.dir, { recursive: true, withFileTypes: true })) {
          const path = join(entry.parentPath, entry.name);
          if (entry.isFile()) seen.push(path.slice(ws.dir.length), readFileSync(path, "utf8"));
        }
        seen.push(ws.spec.prompt, ws.spec.instructions ?? "");
        // Wrong on purpose, so that the next attempt gets problems to read.
        if (which === "revise") {
          ws.write(
            "change-set.yaml",
            "changes: [{ type: retire, id: t2 }, { type: retire, id: t99 }]",
          );
        }
        return [usageEvent(0.01)];
      });
      const web = fakeWeb();
      const env = testEnv(temp, dirs, {
        adapter,
        skillsDir: SKILLS_DIR,
        ...web.env,
        registry: {
          "aws-docs": {
            type: "mcp",
            readTools: [],
            addedAt: "2026-12-12T00:00:00.000Z",
            server: { id: "aws-docs", transport: "stdio", command: "x", args: [], env: {} },
          },
        },
      });
      const course = await rig();
      const result =
        which === "revise"
          ? await runJob(
              reviseOp,
              temp.rigDir,
              { note: "Shorter.", ...(await agreedNames(course, { for: "outline" })) },
              {},
              env,
            )
          : await runJob(
              researchOp,
              temp.rigDir,
              {
                pending: true,
                redo: true,
                ...(await agreedNames(course, { for: "sources", pending: true })),
              },
              {},
              env,
            );
      expect(result.status).toBe("failed");
      expect(adapter.calls.length).toBeGreaterThan(1);
      const text = seen.join("\n");
      expect(text).toContain("Security");
      expect(text.match(MARKER)).toBeNull();
      const { manifest, curriculum } = course;
      const ids = [
        manifest.uuid,
        ...manifest.phases.map(({ id }) => id),
        ...(curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map(({ id }) => id)),
        "identity-policies",
        "aws-docs",
      ];
      expect(ids.filter((id) => text.includes(id))).toEqual([]);
    },
  );

  it.each([
    ["no digest", {}, /needs your agreement to share names.*--share-names sha256:/],
    ["another digest", { shareNames: `sha256:${"0".repeat(64)}` }, /changed since you agreed/],
  ])("does not start with %s", async (_name, args, message) => {
    await commitUpdate(temp);
    const adapter = workspaceAgent(() => [usageEvent(0.01)]);
    const env = testEnv(temp, dirs, { adapter, skillsDir: SKILLS_DIR, ...fakeWeb().env });
    for (const run of [
      () => runJob(reviseOp, temp.rigDir, { note: "More.", ...args }, {}, env),
      () => runJob(researchOp, temp.rigDir, { pending: true, ...args }, {}, env),
      () => runJob(researchOp, temp.rigDir, args, {}, env),
    ]) {
      const refused = await run().catch((cause: unknown) => cause);
      expect(refused).toMatchObject({ exitCode: 3, message: expect.stringMatching(message) });
    }
    expect(adapter.calls).toHaveLength(0);
  });
});
