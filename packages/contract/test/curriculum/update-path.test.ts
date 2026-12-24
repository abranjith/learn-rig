import { describe, expect, it } from "vitest";
import { type JobRequest, updatePath } from "../../src/index.js";
import { course } from "../helpers/course.js";

const PARTS = [
  { id: "l0-all", title: "First look", op: "author", args: { level: "L0" } },
  { id: "l1-roots", title: "More", op: "author", args: { level: "L1", tracks: ["roots"] } },
];
const NOW = { path: "now" };
const plan = (chapters: string[], level = "L1") => ({ path: "plan", chapters, level });
const author = (args: object) => ({
  op: "author",
  args: { level: "L1", bridgesOnly: false, regenerate: false, ...args },
});
const refresh = (args: object = {}) => ({
  op: "refresh",
  args: { checkOnly: false, includeUnreadable: false, ...args },
});

/** One row per line of the table in FEAT-030, section 1.1, and the cases inside a line. */
const TABLE: [string, object, object][] = [
  ["extra questions", { op: "quiz", args: { node: "soil", level: "L0", count: 2 } }, NOW],
  ["flashcards or challenges", { op: "assess", args: { what: "cards" } }, NOW],
  ["a lesson a part covers", author({ node: "water" }), NOW],
  ["a chapter a part covers", author({ tracks: ["roots"] }), NOW],
  ["a part", author({ tracks: ["roots"], phase: "l1-roots" }), NOW],
  [
    "a lesson that is written, at a depth no part covers",
    author({ node: "shoots", regenerate: true }),
    NOW,
  ],
  ["a new comparison", { op: "bridge-add", args: { bridge: "b" } }, NOW],
  ["comparisons only", author({ tracks: ["stems"], bridgesOnly: true }), NOW],
  ["mark as checked", { op: "review", args: { bridges: true } }, NOW],
  ["an instant plan edit", { op: "plan-edit", args: { edits: [] } }, NOW],
  ["check sources", refresh({ checkOnly: true }), NOW],
  // The request itself makes the plan; nothing changes until it is approved.
  ["other topics, through a note", { op: "revise", args: { note: "Add moss." } }, NOW],
  ["one lesson at a depth no part covers", author({ node: "leaves" }), plan(["stems"])],
  ["a chapter where only some lessons exist", author({ tracks: ["stems"] }), plan(["stems"])],
  ["two chapters, one covered", author({ tracks: ["roots", "fruit"] }), plan(["fruit"])],
  ["every chapter", author({}), plan(["stems", "fruit"])],
  ["several lessons", author({ nodes: ["water", "shoots", "harvest"] }), plan(["fruit"])],
  ["several lessons that are covered or written", author({ nodes: ["water", "shoots"] }), NOW],
  ["a depth two steps down", author({ node: "harvest", level: "L2" }), plan(["fruit"], "L2")],
  ["an overview, which has no deeper lesson", author({ node: "stems-overview" }), NOW],
  ["rewrite because sources changed", refresh(), { path: "preview" }],
  ["the same, agreed to", refresh({ expect: `sha256:${"0".repeat(64)}` }), NOW],
];

describe("updatePath", () => {
  it.each(TABLE)("%s", async (_name, request, expected) => {
    const rig = await course({ status: "approved", parts: PARTS, lessons: { shoots: [0, 1] } });
    expect(updatePath(rig, request as JobRequest)).toEqual(expected);
  });

  it("a course without parts never needs a plan for a lesson", async () => {
    const rig = await course({ status: "approved", parts: [] });
    expect(updatePath(rig, author({ node: "leaves" }) as JobRequest)).toEqual(NOW);
    expect(updatePath(rig, refresh() as JobRequest)).toEqual({ path: "preview" });
  });

  it("an outline that isn't approved is for other checks", async () => {
    const rig = await course({ status: "proposed", parts: PARTS });
    for (const request of [author({ node: "leaves" }), refresh()]) {
      expect(updatePath(rig, request as JobRequest)).toEqual(NOW);
    }
    expect(updatePath({ ...rig, curriculum: undefined }, refresh() as JobRequest)).toEqual(NOW);
  });
});
