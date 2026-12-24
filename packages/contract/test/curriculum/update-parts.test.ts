import { describe, expect, it } from "vitest";
import {
  type Curriculum,
  curriculumSchema,
  deriveParts,
  partCovers,
  type Rig,
  updateDepths,
  updateResearchScope,
} from "../../src/index.js";
import { course, PARTS } from "../helpers/course.js";
import { check, paperRigFiles, withUpdate } from "../helpers/rig-files.js";

const lessons = (id: string, level: string, tracks?: string[]) => ({
  id,
  title: id,
  op: "author",
  args: { level, ...(tracks === undefined ? {} : { tracks }) },
});
const approved = (parts: readonly object[] = PARTS) => course({ status: "approved", parts });

const topic = (id: string, role = "concept") => ({ id, title: `Topic ${id}`, role });
/** The outline of a course with one more chapter. */
function withChapter(rig: Rig, id = "seedlings", title = "Seedlings"): Curriculum {
  const nodes = [
    topic(`${id.slice(0, 20)}-overview`, "overview"),
    topic(`${id.slice(0, 20)}-one`),
    topic(`${id.slice(0, 20)}-boss`, "boss"),
  ];
  return curriculumSchema.parse({
    status: "approved",
    tracks: [...(rig.curriculum?.tracks ?? []), { id, title, nodes }],
  });
}
const outlineOf = (rig: Rig) => rig.curriculum as Curriculum;
const short = (parts: ReturnType<typeof deriveParts>) =>
  parts.map(({ id, args }) => [id, args.level ?? args.what, args.tracks]);

describe("partCovers", () => {
  const part = (args: object, op = "author") => ({ op, args }) as Parameters<typeof partCovers>[0];
  it.each([
    [{ level: "L1" }, true],
    [{ level: "L1", tracks: ["a", "b"] }, true],
    [{ level: "L1", tracks: ["b"] }, false],
    [{ level: "L2" }, false],
    [{ level: "L1", bridgesOnly: true }, false],
    [{ level: "L1", bridgesOnly: false }, true],
    [{}, false],
  ])("%j", (args, covers) => {
    expect(partCovers(part(args), { track: "a", level: "L1" })).toBe(covers);
  });
  it("a practice part covers no lessons", () => {
    expect(partCovers(part({ level: "L1" }, "assess"), { track: "a", level: "L1" })).toBe(false);
  });
});

describe("deriveParts", () => {
  it("adds one part for one deeper chapter", async () => {
    const rig = await approved();
    const parts = deriveParts(rig, outlineOf(rig), [{ track: "stems", level: "L2" }]);
    expect(parts).toEqual([
      {
        id: "l2-stems",
        title: "Mastery: Chapter stems",
        op: "author",
        args: { level: "L2", tracks: ["stems"] },
      },
    ]);
  });

  it("brings every shallower depth that no part covers, from shallow to deep", async () => {
    const rig = await approved([lessons("base", "L0")]);
    const parts = deriveParts(rig, outlineOf(rig), [
      { track: "fruit", level: "L2" },
      { track: "roots", level: "L1" },
    ]);
    expect(short(parts)).toEqual([
      ["l1-roots-fruit", "L1", ["roots", "fruit"]],
      ["l2-fruit", "L2", ["fruit"]],
    ]);
    expect(parts[0]?.title).toBe("Practice: Chapter roots, Chapter fruit");
  });

  it("adds nothing for a depth that is covered", async () => {
    const rig = await approved();
    expect(deriveParts(rig, outlineOf(rig), [{ track: "roots", level: "L2" }])).toEqual([]);
    expect(deriveParts(rig, outlineOf(rig), [])).toEqual([]);
  });

  it("a new chapter needs only what no part for all chapters covers", async () => {
    const all = await approved();
    expect(deriveParts(all, withChapter(all), [])).toEqual([]);

    const narrow = await approved([
      lessons("base", "L0", ["roots", "stems", "fruit"]),
      { id: "ch", title: "ch", op: "assess", args: { what: "scenarios", tracks: ["roots"] } },
      { id: "fc", title: "fc", op: "assess", args: { what: "cards", tracks: ["roots"] } },
    ]);
    const parts = deriveParts(narrow, withChapter(narrow), []);
    expect(short(parts)).toEqual([
      ["l0-seedlings", "L0", ["seedlings"]],
      ["scenarios-seedlings", "scenarios", ["seedlings"]],
      ["cards-seedlings", "cards", ["seedlings"]],
    ]);
    expect(parts.map(({ title }) => title)).toEqual([
      "Overview: Seedlings",
      "Challenges: Seedlings",
      "Flashcards: Seedlings",
    ]);
    // An existing chapter gets no practice of its own.
    expect(
      short(deriveParts(narrow, outlineOf(narrow), [{ track: "stems", level: "L1" }])),
    ).toEqual([["l1-stems", "L1", ["stems"]]]);
  });

  it("adds no challenges or flashcards when the course has none", async () => {
    const rig = await approved([lessons("base", "L0", ["roots"])]);
    expect(short(deriveParts(rig, withChapter(rig), []))).toEqual([
      ["l0-seedlings", "L0", ["seedlings"]],
    ]);
  });

  it("a new topic in a chapter gets a part only when none covers the chapter", async () => {
    const add = (rig: Rig): Curriculum => {
      const [roots, ...rest] = outlineOf(rig).tracks;
      const nodes = [...(roots?.nodes ?? []), topic("moss")];
      return curriculumSchema.parse({ status: "approved", tracks: [{ ...roots, nodes }, ...rest] });
    };
    const covered = await approved();
    expect(deriveParts(covered, add(covered), [])).toEqual([]);
    const open = await approved([lessons("base", "L0", ["stems"])]);
    expect(short(deriveParts(open, add(open), []))).toEqual([["l0-roots", "L0", ["roots"]]]);
  });

  it("gives a taken id a number and cuts long ids and titles", async () => {
    const rig = await approved([lessons("base", "L0"), lessons("l1-stems", "L1", ["roots"])]);
    const [part] = deriveParts(rig, outlineOf(rig), [{ track: "stems", level: "L1" }]);
    expect(part?.id).toBe("l1-stems-2");

    const id = `a${"-very".repeat(24)}`;
    const long = withChapter(rig, id, "T".repeat(200));
    const [cut] = deriveParts(rig, long, [{ track: id, level: "L1" }]);
    expect(cut?.id.length).toBeLessThanOrEqual(120);
    expect(cut?.id).toMatch(/[a-z0-9]$/);
    expect(cut?.title).toHaveLength(200);
  });

  it("ignores a chapter that isn't in the outline", async () => {
    const rig = await approved();
    expect(deriveParts(rig, outlineOf(rig), [{ track: "nope", level: "L2" }])).toEqual([]);
  });
});

describe("updateResearchScope and updateDepths", () => {
  it("covers new topics and topics that go deeper, without challenges", async () => {
    const { result } = await check(withUpdate(await paperRigFiles("aws-mini")));
    const rig = result.rig as Rig;
    expect(updateResearchScope(rig)).toEqual([
      {
        track: "security",
        nodes: [
          { id: "security-overview", reason: "new", levels: ["L0"] },
          { id: "identity-policies", reason: "new", levels: ["L0", "L1"] },
        ],
      },
      { track: "compute", nodes: [{ id: "instance-basics", reason: "deeper", levels: ["L1"] }] },
    ]);
    expect(updateDepths(rig)).toEqual([
      { track: "compute", level: "L1" },
      { track: "security", level: "L1" },
    ]);
  });

  it("leaves out a lesson that is written already", async () => {
    const base = await course({
      status: "approved",
      contract: "^1.4.0",
      parts: [lessons("base", "L0")],
      lessons: { shoots: [0, 1] },
    });
    const rig: Rig = {
      ...base,
      curriculum: {
        ...outlineOf(base),
        pendingChangeSet: {
          note: "x",
          changes: [{ type: "add-phase", phase: lessons("l1-stems", "L1", ["stems"]) as never }],
        },
      },
    };
    expect(updateResearchScope(rig)).toEqual([
      { track: "stems", nodes: [{ id: "leaves", reason: "deeper", levels: ["L1"] }] },
    ]);
  });

  it("is empty without waiting changes, and when they no longer apply", async () => {
    const rig = await approved();
    expect(updateResearchScope(rig)).toEqual([]);
    expect(updateDepths(rig)).toEqual([]);
    const pendingChangeSet = { note: "x", changes: [{ type: "retire" as const, id: "nope" }] };
    const broken = { ...rig, curriculum: { ...outlineOf(rig), pendingChangeSet } };
    expect(updateResearchScope(broken)).toEqual([]);
  });
});
