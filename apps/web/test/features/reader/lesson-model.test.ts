import type { LayerResponse, NodeDetail } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import type { AvailableRig } from "../../../src/features/course/types.js";
import {
  currentStage,
  depthOptions,
  handOff,
  hiddenTopics,
  type LessonStage,
  lessonStages,
  liftAnalogies,
  nextTopic,
  type StageId,
  stepSources,
} from "../../../src/features/reader/lesson-model.js";
import { deeperDetail, detail, layer, node } from "../../support/fake-api.js";

const ids = (stages: readonly LessonStage[]) => stages.map(({ id }) => id);

describe("lessonStages", () => {
  it.each([
    [{ hunches: 1, steps: 3, questions: 2 }, ["guess", "learn", "check", "next"]],
    [{ hunches: 0, steps: 3, questions: 2 }, ["learn", "check", "next"]],
    [{ hunches: 2, steps: 3, questions: 0 }, ["guess", "learn", "next"]],
    [{ hunches: 0, steps: 0, questions: 0 }, ["learn", "next"]],
  ])("%o gives %o", (input, expected) => {
    expect(ids(lessonStages({ ...input, mode: "scroll" }))).toEqual(expected);
  });

  it("labels Learn with the step count, or the position in step mode", () => {
    const learn = (input: Parameters<typeof lessonStages>[0]) =>
      lessonStages(input).find(({ id }) => id === "learn")?.label;
    expect(learn({ hunches: 0, steps: 3, questions: 0, mode: "scroll" })).toBe("Learn · 3 steps");
    expect(learn({ hunches: 0, steps: 1, questions: 0, mode: "scroll" })).toBe("Learn · 1 step");
    expect(learn({ hunches: 0, steps: 3, questions: 0, mode: "scroll", stepIndex: 1 })).toBe(
      "Learn · 3 steps",
    );
    expect(learn({ hunches: 0, steps: 3, questions: 0, mode: "step", stepIndex: 1 })).toBe(
      "Learn · step 2 of 3",
    );
    expect(learn({ hunches: 0, steps: 3, questions: 0, mode: "step", stepIndex: 9 })).toBe(
      "Learn · step 3 of 3",
    );
    expect(learn({ hunches: 0, steps: 0, questions: 0, mode: "step", stepIndex: 0 })).toBe(
      "Learn · 0 steps",
    );
  });

  it("gives each stage its anchor and sentence-case label", () => {
    expect(lessonStages({ hunches: 1, steps: 2, questions: 1, mode: "scroll" })).toEqual([
      { id: "guess", label: "Quick guess", anchor: "lesson-guess" },
      { id: "learn", label: "Learn · 2 steps", anchor: "lesson-learn" },
      { id: "check", label: "Check yourself", anchor: "lesson-check" },
      { id: "next", label: "Next topic", anchor: "lesson-next" },
    ]);
  });
});

describe("currentStage", () => {
  const stages = lessonStages({ hunches: 1, steps: 2, questions: 1, mode: "scroll" });
  const set = (...values: StageId[]) => new Set(values);
  it.each([
    [set(), set(), "guess", []],
    [set("guess", "learn"), set(), "learn", ["guess"]],
    [set("check"), set(), "check", ["guess", "learn"]],
    [set(), set("guess", "learn"), "learn", ["guess"]],
    [set("next"), set("guess"), "next", ["guess", "learn", "check"]],
  ])("visible %o, reached %o → %s", (visible, reached, current, done) => {
    expect(currentStage(stages, visible, reached)).toEqual({ current, done });
  });

  it("ignores stages the lesson doesn't have", () => {
    const short = lessonStages({ hunches: 0, steps: 2, questions: 0, mode: "scroll" });
    expect(currentStage(short, set("check", "guess"))).toEqual({ current: "learn", done: [] });
  });
});

describe("depthOptions", () => {
  const levels = [
    { id: "L0", label: "Overview" },
    { id: "L1", label: "" },
    { id: "L2", label: "Expert" },
  ];
  const layers = [
    { level: 0, levelId: "L0" },
    { level: 2, levelId: "L2" },
  ] as NodeDetail["layers"];

  it("lists every declared depth in order with labels, written and current flags", () => {
    expect(depthOptions(levels, { role: "concept", layers }, "L2")).toEqual([
      { id: "L0", label: "Overview", written: true, current: false },
      { id: "L1", label: "Depth 2", written: false, current: false },
      { id: "L2", label: "Expert", written: true, current: true },
    ]);
  });

  it("gives challenges and unwritten topics no options", () => {
    expect(depthOptions(levels, { role: "boss", layers }, "L0")).toEqual([]);
    expect(depthOptions(levels, { role: "concept", layers: [] }, "L0")).toEqual([]);
  });
});

describe("stepSources", () => {
  const base = layer.sources[0];
  if (!base) throw new Error("Expected a fixture source");
  const sources: LayerResponse["sources"] = [
    base,
    { ...base, id: "second", url: "https://example.org/second" },
    { ...base, id: "plain", url: "http://example.org" as never },
  ];

  it("numbers by the depth's source order, not the cite order", () => {
    expect(
      stepSources(["second", "reference"], sources).map(({ number, entry }) => [number, entry.id]),
    ).toEqual([
      [1, "reference"],
      [2, "second"],
    ]);
  });

  it("drops unknown and repeated ids and handles empty cites", () => {
    expect(stepSources(["missing", "second", "second"], sources)).toHaveLength(1);
    expect(stepSources([], sources)).toEqual([]);
  });

  it("never links a non-https source", () => {
    expect(stepSources(["plain"], sources)[0]?.entry.href).toBeUndefined();
    expect(stepSources(["reference"], sources)[0]?.entry.href).toBe(base.url);
  });
});

describe("liftAnalogies", () => {
  const prose = { kind: "prose" as const, node: { type: "paragraph", children: [] } };
  const analogy = (familiar: string) => ({ kind: "analogy" as const, familiar, blocks: [prose] });
  const beats: LayerResponse["body"]["beats"] = [
    { id: "a", cite: [], blocks: [prose, analogy("Post office")] },
    { id: "b", cite: ["x"], blocks: [analogy("Library")] },
    { id: "c", cite: [], blocks: [{ kind: "callout", blocks: [analogy("Nested")] }] },
  ];

  it("moves top-level analogies out with their step number and keeps nested ones", () => {
    const original = structuredClone(beats);
    const { beats: lifted, analogies } = liftAnalogies(beats);
    expect(analogies.map(({ step, block }) => [step, block.familiar])).toEqual([
      [1, "Post office"],
      [2, "Library"],
    ]);
    expect(lifted.map(({ blocks }) => blocks.length)).toEqual([1, 0, 1]);
    expect(lifted[1]?.cite).toEqual(["x"]);
    expect(lifted[2]).toBe(beats[2]);
    expect(beats).toEqual(original);
  });

  it("returns nothing to lift from an empty lesson", () => {
    expect(liftAnalogies([])).toEqual({ beats: [], analogies: [] });
  });
});

function withSecondChapter(): AvailableRig {
  const rig = structuredClone(detail);
  const first = rig.curriculum.tracks[0];
  const covered = rig.coverage.tracks[0];
  const topic = first?.nodes[0];
  const cells = covered?.nodes[0];
  if (!first || !covered || !topic || !cells) throw new Error("Expected a covered topic");
  rig.curriculum.tracks.push(
    {
      ...first,
      id: "removed-track",
      retired: true,
      nodes: [{ ...topic, id: "in-removed" }],
    },
    {
      ...first,
      id: "next-track",
      nodes: [
        { ...topic, id: "boss-topic", role: "boss" },
        { ...topic, id: "unwritten-topic" },
        { ...topic, id: "second-topic", title: "Second topic" },
      ],
    },
  );
  rig.coverage.tracks.push(
    { ...covered, id: "removed-track", nodes: [{ ...cells, id: "in-removed" }] },
    {
      ...covered,
      id: "next-track",
      nodes: [
        { ...cells, id: "boss-topic" },
        { ...cells, id: "second-topic", levels: { L0: "none", L1: "reviewed" } },
      ],
    },
  );
  return rig;
}

describe("nextTopic", () => {
  it("skips removed chapters, challenges and unwritten topics, then ends", () => {
    const rig = withSecondChapter();
    expect(nextTopic(detail, "first-topic")).toBeUndefined();
    expect(nextTopic(rig, "first-topic")).toEqual({
      id: "second-topic",
      title: "Second topic",
      level: "L1",
    });
    expect(nextTopic(rig, "second-topic")).toBeUndefined();
    expect(nextTopic(rig, "unknown")).toBeUndefined();
  });

  it("marks a topic the map hides instead of naming it as visible", () => {
    const rig = withSecondChapter();
    expect(nextTopic(rig, "first-topic", (id) => id === "second-topic")).toEqual({
      id: "second-topic",
      title: "Second topic",
      level: "L1",
      hidden: true,
    });
    expect(nextTopic(rig, "first-topic", () => false)).not.toHaveProperty("hidden");
  });
});

describe("hiddenTopics", () => {
  it("hides nothing with game elements off, even when progress says hidden", () => {
    const hidden = hiddenTopics(false, { a: false });
    expect(hidden("a")).toBe(false);
    expect(hidden("b")).toBe(false);
  });

  it("follows the map's reveal state with game elements on", () => {
    const hidden = hiddenTopics(true, { a: false, b: true });
    expect(hidden("a")).toBe(true);
    expect(hidden("b")).toBe(false);
    expect(hidden("not-in-progress")).toBe(false);
  });

  it("hides every topic until progress has loaded, so no title shows early", () => {
    expect(hiddenTopics(true, undefined)("a")).toBe(true);
  });
});

describe("handOff", () => {
  const twoDepths = { ...node, layers: [...node.layers, { ...node.layers[0], levelId: "L1" }] };

  it("offers the next topic and a deeper written depth", () => {
    expect(handOff(withSecondChapter(), twoDepths as NodeDetail, "L0")).toEqual({
      next: { id: "second-topic", title: "Second topic", level: "L1" },
      deeper: "L1",
      end: false,
    });
  });

  it("passes the hidden mark through to the next topic", () => {
    expect(
      handOff(withSecondChapter(), twoDepths as NodeDetail, "L0", hiddenTopics(true, {})).next,
    ).toEqual({ id: "second-topic", title: "Second topic", level: "L1" });
    expect(
      handOff(
        withSecondChapter(),
        twoDepths as NodeDetail,
        "L0",
        hiddenTopics(true, { "second-topic": false }),
      ).next,
    ).toEqual({ id: "second-topic", title: "Second topic", level: "L1", hidden: true });
  });

  it("offers to write the next depth for an active concept on an approved outline", () => {
    expect(handOff(deeperDetail, node, "L0")).toEqual({
      writeNext: { id: "L1", label: "Explore" },
      end: true,
    });
  });

  it("names the chapter to plan first when no part writes the next depth", () => {
    expect(handOff(detail, node, "L0").writeNext).toEqual({
      id: "L1",
      label: "Explore",
      plan: ["track-one"],
    });
  });

  it.each([
    ["a removed topic", { ...node, retired: true }, detail],
    ["a challenge", { ...node, role: "boss" as const }, detail],
    [
      "a proposed outline",
      node,
      { ...detail, curriculum: { ...detail.curriculum, status: "proposed" as const } },
    ],
  ])("doesn't offer writing for %s", (_name, topic, rig) => {
    expect(handOff(rig, topic, "L0").writeNext).toBeUndefined();
  });

  it("offers nothing deeper at the last depth or an undeclared one", () => {
    expect(handOff(detail, twoDepths as NodeDetail, "L1")).toEqual({ end: true });
    expect(handOff(detail, node, "L9")).toEqual({ end: true });
  });
});
