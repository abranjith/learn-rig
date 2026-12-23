import { describe, expect, it } from "vitest";
import type { PlanEdit } from "../../src/index.js";
import { apply, codesOf, course, PARTS, partsOf } from "../helpers/course.js";

const drop = (chapter: string, level: string): PlanEdit => ({ type: "drop-depth", chapter, level });
const order = (...parts: string[]): PlanEdit => ({ type: "order-parts", parts });
const removePart = (part: string): PlanEdit => ({ type: "remove-part", part });
const part = (id: string, op: string, args: object) => ({ id, title: `Part ${id}`, op, args });
const BASE = part("base", "author", { level: "L0" });

describe("dropping a depth", () => {
  it("drops the deeper ones too, from parts with and without a chapter list", async () => {
    const { next, notes } = apply(await course(), [drop("roots", "L1")]);
    expect(partsOf(next)).toEqual([
      ["l0-all", "L0", "all"],
      ["l1-all", "L1", ["stems", "fruit"]],
      ["challenges", "-", "all"],
    ]);
    expect(notes.map(({ message }) => message)).toEqual([
      '"Chapter roots" no longer goes to Practice (L1) or Mastery (L2). Its challenge stays.',
    ]);
  });

  it("refuses L0, a depth no part plans, and an unknown chapter", async () => {
    expect(
      codesOf(await course(), [drop("roots", "L0"), drop("stems", "L2"), drop("x", "L1")]),
    ).toEqual([
      [0, "plan.depth.base"],
      [1, "plan.depth.unknown"],
      [2, "plan.chapter.unknown"],
    ]);
  });

  it("takes comparisons and flashcards at the depth with it", async () => {
    const rig = await course({
      parts: [
        BASE,
        part("deep", "author", { level: "L1" }),
        part("compare", "author", { level: "L1", bridgesOnly: true, tracks: ["roots"] }),
        part("cards", "assess", { what: "cards", level: "L1", tracks: ["roots", "stems"] }),
        part("all-cards", "assess", { what: "cards" }),
      ],
    });
    expect(partsOf(apply(rig, [drop("roots", "L1")]).next)).toEqual([
      ["base", "L0", "all"],
      ["deep", "L1", ["stems", "fruit"]],
      ["cards", "L1", ["stems"]],
      ["all-cards", "-", "all"],
    ]);
  });

  it("moves the challenge to the next part at a depth that is left", async () => {
    const rig = await course({
      parts: [
        BASE,
        part("deep", "author", { level: "L1" }),
        part("hard", "assess", { what: "scenarios", level: "L1", tracks: ["roots", "stems"] }),
        part("easy", "assess", { what: "scenarios", level: "L0", tracks: ["fruit"] }),
      ],
    });
    expect(partsOf(apply(rig, [drop("roots", "L1")]).next).slice(2)).toEqual([
      ["hard", "L1", ["stems"]],
      ["easy", "L0", ["fruit", "roots"]],
    ]);
  });

  it("gives the challenge its own part when there is none, with a free id", async () => {
    const parts = [
      BASE,
      part("deep", "author", { level: "L1" }),
      part("hard", "assess", { what: "scenarios", level: "L1" }),
      part("hard-l0", "assess", { what: "cards" }),
    ];
    const { next } = apply(await course({ parts }), [drop("roots", "L1")]);
    expect(partsOf(next).slice(2)).toEqual([
      ["hard", "L1", ["stems", "fruit"]],
      ["hard-l0-2", "L0", ["roots"]],
      ["hard-l0", "-", "all"],
    ]);
    expect(next.manifest.phases[3]?.title).toBe("Part hard: Chapter roots");
  });

  it("keeps the depth above the dropped one for the challenge", async () => {
    const parts = [
      BASE,
      part("one", "author", { level: "L1" }),
      part("two", "author", { level: "L2" }),
      part("hard", "assess", { what: "scenarios", level: "L2", tracks: ["roots"] }),
    ];
    const { next } = apply(await course({ parts }), [drop("roots", "L2")]);
    expect(partsOf(next).at(-1)).toEqual(["hard-l1", "L1", ["roots"]]);
    expect(next.manifest.phases.at(-1)?.title).toBe("Part hard");
  });
});

describe("the build order", () => {
  it("refuses a part before the lessons it needs, and a first part without L0", async () => {
    const rig = await course();
    expect(codesOf(rig, [order("l0-all", "l2-roots", "l1-all", "challenges")])).toEqual([
      [0, "plan.parts.order"],
    ]);
    expect(codesOf(rig, [order("l1-all", "l0-all", "l2-roots", "challenges")])).toContainEqual([
      0,
      "plan.parts.first",
    ]);
    expect(codesOf(rig, [removePart("l0-all")])).toContainEqual([0, "plan.parts.first"]);
    expect(codesOf(rig, [order("l0-all"), removePart("x")])).toEqual([
      [0, "plan.order.mismatch"],
      [1, "plan.part.unknown"],
    ]);
  });

  it("judges the list as a whole: two orders may be valid only together", async () => {
    const { next } = apply(await course(), [
      order("l1-all", "l0-all", "l2-roots", "challenges"),
      order("l0-all", "challenges", "l1-all", "l2-roots"),
    ]);
    expect(next.manifest.phases.map(({ id }) => id)).toEqual([
      "l0-all",
      "challenges",
      "l1-all",
      "l2-roots",
    ]);
  });

  it("a problem that was there before doesn't block another edit", async () => {
    const [first, second, third, fourth] = PARTS as unknown as [object, object, object, object];
    const rig = await course({ parts: [first, third, second, fourth] });
    expect(codesOf(rig, [removePart("challenges")])).toEqual([]);
    const headless = await course({ parts: [fourth, second] });
    expect(codesOf(headless, [removePart("l1-all")])).toEqual([]);
  });

  it("says what the course loses with a part", async () => {
    const rig = await course();
    const lost = (id: string) => apply(rig, [removePart(id)]).notes.at(-1)?.message;
    expect(lost("l2-roots")).toBe(
      'The course will no longer have lessons at Mastery (L2) for "Chapter roots".',
    );
    expect(lost("challenges")).toContain("a challenge");
  });

  it("on an approved course only parts that haven't started can move or go", async () => {
    const topics = ["soil", "water", "seeds", "shoots", "leaves", "harvest"];
    const all = [...topics, "roots-overview", "stems-overview", "fruit-overview"];
    const rig = await course({
      status: "approved",
      lessons: { ...Object.fromEntries(all.map((id) => [id, [0]])), soil: [0, 1] },
    });
    expect(codesOf(rig, [removePart("l0-all"), removePart("l1-all")])).toEqual([
      [0, "plan.part.started"],
      [1, "plan.part.started"],
    ]);
    expect(codesOf(rig, [order("l0-all", "challenges", "l1-all", "l2-roots")])).toEqual([
      [0, "plan.part.started"],
    ]);
    expect(codesOf(rig, [order("l1-all", "l0-all", "l2-roots", "challenges")])).toContainEqual([
      0,
      "plan.part.started",
    ]);
    const { next } = apply(rig, [
      order("l0-all", "l1-all", "challenges", "l2-roots"),
      removePart("l2-roots"),
    ]);
    expect(next.manifest.phases.map(({ id }) => id)).toEqual(["l0-all", "l1-all", "challenges"]);
  });
});
