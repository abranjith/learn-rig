import { describe, expect, it } from "vitest";
import {
  type Change,
  type ChangeSet,
  changeSetSchema,
  courseUpdate,
  courseUpdateSchema,
  type Rig,
} from "../../src/index.js";
import { course, plannedPage } from "../helpers/course.js";
import { check, paperRigFiles, withUpdate } from "../helpers/rig-files.js";

const PARTS = [{ id: "base", title: "First look", op: "author", args: { level: "L0" } }];

async function pending(changes: readonly object[], extra: object = {}, options: object = {}) {
  const rig = await course({
    status: "approved",
    contract: "^1.4.0",
    parts: PARTS,
    domains: ["docs.example.org"],
    ...options,
  });
  return withSet(rig, changes, extra);
}
function withSet(rig: Rig, changes: readonly object[], extra: object = {}): Rig {
  if (rig.curriculum === undefined) throw new Error("no outline");
  const pendingChangeSet: ChangeSet = changeSetSchema.parse({ note: "More.", changes, ...extra });
  return { ...rig, curriculum: { ...rig.curriculum, pendingChangeSet } };
}
function viewOf(rig: Rig) {
  const update = courseUpdate(rig);
  if (update === null) throw new Error("no update");
  return courseUpdateSchema.parse(update);
}
const topics = (rig: Rig) =>
  viewOf(rig).chapters.flatMap(({ id, topics: list }) =>
    list.map((topic) => [id, topic.id, topic.status, topic.from]),
  );
const deeper = (tracks: string[], level = "L1") => ({
  type: "add-phase",
  phase: {
    id: `more-${level.toLowerCase()}`,
    title: "More",
    op: "author",
    args: { level, tracks },
  },
});
const node = (id: string, extra: object = {}) => ({ id, title: `Topic ${id}`, ...extra });

describe("courseUpdate", () => {
  it("is null when nothing waits", async () => {
    expect(courseUpdate(await course({ status: "approved" }))).toBeNull();
    expect(courseUpdate({ ...(await course()), curriculum: undefined })).toBeNull();
  });

  it("shows the fixture as chapters, sources, sites and parts", async () => {
    const { result } = await check(withUpdate(await paperRigFiles("aws-mini")));
    const view = viewOf(result.rig as Rig);
    const slim = {
      ...view,
      chapters: view.chapters.map((chapter) => ({
        ...chapter,
        topics: chapter.topics.map((topic) => ({
          ...topic,
          planned: topic.planned.map(({ id }) => id),
        })),
      })),
    };
    expect(slim).toMatchInlineSnapshot(`
      {
        "attention": [
          {
            "kind": "one-source",
            "node": "instance-basics",
            "title": "EC2 instances",
          },
        ],
        "chapters": [
          {
            "deeper": [
              "L1",
            ],
            "id": "security",
            "reordered": false,
            "status": "new",
            "summary": "Who may do what, and how you prove it.",
            "title": "Security",
            "topics": [
              {
                "id": "security-overview",
                "levels": [
                  "L0",
                ],
                "planned": [
                  "iam-introduction",
                  "security-pillar",
                ],
                "requires": [],
                "role": "overview",
                "status": "new",
                "summary": "The questions every request must answer.",
                "title": "Security at a glance",
              },
              {
                "id": "identity-policies",
                "levels": [
                  "L0",
                  "L1",
                ],
                "planned": [
                  "policy-evaluation",
                  "access-control",
                ],
                "requires": [
                  "Security at a glance",
                ],
                "role": "concept",
                "status": "new",
                "summary": "How a request is allowed or denied.",
                "title": "Identity policies",
              },
              {
                "id": "security-boss",
                "levels": [],
                "planned": [],
                "requires": [
                  "Identity policies",
                ],
                "role": "boss",
                "status": "new",
                "title": "Security review",
              },
            ],
          },
          {
            "deeper": [
              "L1",
            ],
            "id": "compute",
            "reordered": false,
            "status": "changed",
            "summary": "Running code on virtual machines.",
            "title": "Compute",
            "topics": [
              {
                "id": "instance-basics",
                "levels": [
                  "L1",
                ],
                "planned": [
                  "instance-lifecycle",
                ],
                "requires": [
                  "Virtual private clouds",
                ],
                "role": "concept",
                "status": "deeper",
                "summary": "Virtual machines, instance types and where they live in your network.",
                "title": "EC2 instances",
              },
            ],
          },
        ],
        "leftOut": [
          {
            "title": "Incident response",
            "why": "It needs an organization with several teams, which this small course does not assume.",
          },
        ],
        "note": "Add a chapter on security and go deeper on compute.",
        "openWebChange": false,
        "parts": [
          {
            "chapters": [
              "Security",
              "Compute",
            ],
            "id": "l1-compute-security",
            "level": "L1",
            "op": "author",
            "title": "Working knowledge: Compute, Security",
            "total": 2,
            "unit": "lesson",
          },
          {
            "chapters": [
              "Security",
            ],
            "id": "scenarios-security",
            "op": "assess",
            "title": "Challenges: Security",
            "total": 1,
            "unit": "challenge",
          },
        ],
        "problems": [],
        "sites": [
          {
            "host": "owasp.org",
            "topics": 1,
          },
        ],
        "size": {
          "challenges": 1,
          "chapters": 1,
          "lessons": 4,
          "topics": 3,
        },
      }
    `);
  });

  it("gives each topic one status, the first that fits", async () => {
    const rig = await pending([
      { type: "add", track: "roots", node: node("moss"), after: "soil" },
      { type: "retire", id: "water" },
      { type: "requires", id: "seeds", requires: ["soil"] },
      { type: "rename", id: "shoots", newId: "sprouts", title: "Sprouts" },
      { type: "move", id: "sprouts", toTrack: "fruit" },
      { type: "move", id: "leaves", toTrack: "fruit" },
      { type: "requires", id: "leaves", requires: [] },
      { type: "requires", id: "harvest", requires: [] },
      deeper(["fruit"]),
    ]);
    expect(topics(rig)).toEqual([
      ["roots", "moss", "new", undefined],
      ["roots", "water", "removed", undefined],
      ["roots", "seeds", "changed", undefined],
      ["fruit", "harvest", "deeper", undefined],
      ["fruit", "sprouts", "renamed", "Topic shoots"],
      ["fruit", "leaves", "moved", "Chapter stems"],
    ]);
    expect(viewOf(rig).chapters.map(({ id, deeper: levels }) => [id, levels])).toEqual([
      ["roots", []],
      ["fruit", ["L1"]],
    ]);
  });

  it("a prerequisite that is only renamed is no change", async () => {
    const rig = await pending([{ type: "rename", id: "soil", newId: "earth", title: "Earth" }]);
    expect(topics(rig)).toEqual([["roots", "earth", "renamed", "Topic soil"]]);
    const added = viewOf(
      await pending([
        { type: "rename", id: "soil", newId: "earth", title: "Earth" },
        { type: "add", track: "roots", node: node("moss", { requires: ["earth"] }) },
      ]),
    );
    expect(added.chapters[0]?.topics.find(({ id }) => id === "moss")?.requires).toEqual(["Earth"]);
  });

  it("a removed chapter lists its topics as removed", async () => {
    const view = viewOf(await pending([{ type: "retire", id: "stems" }]));
    expect(view.chapters).toHaveLength(1);
    expect(view.chapters[0]).toMatchObject({ id: "stems", status: "removed", deeper: [] });
    expect(view.chapters[0]?.topics.map(({ id, status }) => [id, status])).toEqual([
      ["stems-overview", "removed"],
      ["shoots", "removed"],
      ["leaves", "removed"],
      ["stems-boss", "removed"],
    ]);
    expect(view.size).toEqual({ chapters: 0, topics: 0, lessons: 0, challenges: 0 });
  });

  it("shows a new order, but not when a topic only came or went", async () => {
    const order = ["roots-overview", "water", "soil", "seeds", "roots-boss"];
    const view = viewOf(await pending([{ type: "reorder", track: "roots", order }]));
    expect(view.chapters).toEqual([
      expect.objectContaining({ id: "roots", reordered: true, topics: [], status: "changed" }),
    ]);
    const moved = viewOf(
      await pending([
        { type: "retire", id: "water" },
        { type: "move", id: "soil", toTrack: "fruit" },
        { type: "add", track: "roots", node: node("moss"), after: "roots-overview" },
      ]),
    );
    expect(moved.chapters.map(({ reordered }) => reordered)).toEqual([false, false]);
  });

  it("asks for sources only when someone looked for them", async () => {
    const add: Change[] = [
      { type: "add", track: "roots", node: node("moss") as never },
      { type: "add", track: "roots", node: node("fern") as never },
    ];
    expect(viewOf(await pending(add)).attention).toEqual([]);
    const page = (id: string) => plannedPage(`https://docs.example.org/${id}`, id);
    const view = viewOf(await pending(add, { sources: [{ node: "moss", planned: [page("a")] }] }));
    expect(view.attention).toEqual([
      { kind: "no-source", node: "fern", title: "Topic fern" },
      { kind: "one-source", node: "moss", title: "Topic moss" },
    ]);
    // A topic that goes deeper counts the pages it has already.
    const deep = await pending(
      [deeper(["fruit"])],
      { sources: [{ node: "harvest", planned: [page("b")] }] },
      { planned: { harvest: ["https://docs.example.org/old"] } },
    );
    expect(viewOf(deep).attention).toEqual([]);
  });

  it("counts only what the update adds", async () => {
    const chapter = (id: string) => ({
      type: "add-track",
      track: {
        id,
        title: id,
        nodes: [
          node(`${id}-o`, { role: "overview" }),
          node(`${id}-t`),
          node(`${id}-b`, { role: "boss" }),
        ],
      },
    });
    const parts = [
      ...PARTS,
      { id: "ch", title: "Challenges", op: "assess", args: { what: "scenarios" } },
    ];
    const view = viewOf(await pending([chapter("a"), deeper(["a", "fruit"])], {}, { parts }));
    // Two overviews and topics at L0 from the part for all chapters, and L1 for `a-t`, `harvest`.
    expect(view.size).toEqual({ chapters: 1, topics: 3, lessons: 4, challenges: 1 });
    expect(view.parts).toEqual([
      {
        id: "more-l1",
        title: "More",
        op: "author",
        level: "L1",
        chapters: ["Chapter fruit", "a"],
        total: 2,
        unit: "lesson",
      },
    ]);
  });

  it("says when lessons lose the web, only for a course with private sources", async () => {
    const sources = [{ node: "moss", planned: [plannedPage("https://docs.example.org/a", "a")] }];
    const add = [{ type: "add", track: "roots", node: node("moss") }];
    const open = await pending(add, { sources });
    expect(viewOf(open).openWebChange).toBe(false);
    const own: Rig = {
      ...open,
      manifest: {
        ...open.manifest,
        sourcePolicy: { ...open.manifest.sourcePolicy, local: ["notes"] },
      },
    };
    expect(viewOf(own).openWebChange).toBe(true);
    const already = await pending(
      add,
      { sources },
      { planned: { soil: ["https://docs.example.org/old"] } },
    );
    const manifest = own.manifest;
    expect(viewOf({ ...already, manifest }).openWebChange).toBe(false);
  });

  it("an update that no longer applies says why, and still shows its note", async () => {
    const view = viewOf(await pending([{ type: "rename", id: "nope", newId: "yes" }]));
    expect(view).toMatchObject({ note: "More.", chapters: [], parts: [] });
    expect(view.problems.map(({ code }) => code)).toEqual(["changeSet.apply.unknown"]);
  });
});
