import type { Profile, RigDetail } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import {
  continueModel,
  courseProgress,
  courseTint,
  greeting,
  isFirstRun,
} from "../../../src/features/home/models.js";
import { detail, rig } from "../../support/fake-api.js";

const counts = { unseen: 0, studied: 0, checked: 0, retained: 0, applied: 0 };
const profileRig = (mastery: Partial<typeof counts>, nodes = 4): Profile["rigs"][number] => ({
  uuid: rig.uuid,
  humanId: rig.id,
  title: rig.title,
  availability: "available",
  nodes,
  mastery: { ...counts, ...mastery },
  collection: { none: 0, bronze: 0, silver: 0, gold: 0, foil: 0 },
  reviewItems: 0,
  challenges: { total: 0, won: 0 },
});

describe("greeting", () => {
  it.each([
    [4, "Good evening"],
    [5, "Good morning"],
    [11, "Good morning"],
    [12, "Good afternoon"],
    [17, "Good afternoon"],
    [18, "Good evening"],
    [0, "Good evening"],
    [23, "Good evening"],
  ])("hour %i → %s", (hour, expected) => {
    expect(greeting(hour)).toBe(expected);
  });
});

describe("isFirstRun", () => {
  it.each([
    ["no courses", [], true],
    ["every topic New", [profileRig({ unseen: 4 }), profileRig({ unseen: 2 })], true],
    ["one Read topic", [profileRig({ unseen: 3 }), profileRig({ studied: 1, unseen: 3 })], false],
    ["one Answered topic", [profileRig({ checked: 1 })], false],
    ["one Remembered topic", [profileRig({ retained: 1 })], false],
    ["one Mastered topic", [profileRig({ applied: 1 })], false],
  ])("%s → %s", (_label, rigs, expected) => {
    expect(isFirstRun({ rigs })).toBe(expected);
  });
});

const available = detail;
const curriculum = (
  tracks: Extract<RigDetail, { availability: "available" }>["curriculum"]["tracks"],
) => ({
  ...available,
  curriculum: { ...available.curriculum, tracks },
});
const node = (
  id: string,
  extra: Partial<{ role: "concept" | "overview" | "boss"; retired: boolean; summary: string }> = {},
) => ({
  id,
  title: `Title ${id}`,
  role: extra.role ?? ("concept" as const),
  requires: [],
  retired: extra.retired ?? false,
  ...(extra.summary ? { summary: extra.summary } : {}),
});
const suggestion = (nodeId: string) => ({
  rigUuid: rig.uuid,
  rigTitle: rig.title,
  nodeId,
  nodeTitle: `Title ${nodeId}`,
  level: "L1",
});

describe("continueModel", () => {
  const course = curriculum([
    { id: "old", title: "Old chapter", retired: true, nodes: [node("gone")] },
    {
      id: "basics",
      title: "Basics",
      retired: false,
      nodes: [
        node("intro", { role: "overview" }),
        node("a", { summary: "About a" }),
        node("removed", { retired: true }),
        node("b"),
        node("c"),
        node("final", { role: "boss" }),
      ],
    },
  ]);

  it("follows curriculum order, leaves out challenges and removed topics, and marks states", () => {
    const model = continueModel(suggestion("b"), course, {
      nodes: { intro: "studied", a: "checked", c: "unseen", final: "applied" },
    });
    expect(model).toEqual({
      courseUuid: rig.uuid,
      courseTitle: rig.title,
      chapterTitle: "Basics",
      topicTitle: "Title b",
      topicSummary: undefined,
      segments: ["done", "done", "next", "todo"],
      done: 2,
      total: 4,
      target: `/courses/${rig.uuid}/topics/b/1`,
    });
  });

  it("keeps the summary when the topic has one", () => {
    expect(continueModel(suggestion("a"), course, { nodes: {} })?.topicSummary).toBe("About a");
  });

  it("marks the suggestion next even when it was read before", () => {
    expect(continueModel(suggestion("a"), course, { nodes: { a: "studied" } })?.segments).toEqual([
      "todo",
      "next",
      "todo",
      "todo",
    ]);
  });

  it.each([
    ["a topic in a removed chapter", suggestion("gone"), course],
    ["a removed topic", suggestion("removed"), course],
    ["a topic not in the course", suggestion("missing"), course],
    [
      "an unavailable course",
      suggestion("a"),
      {
        ...rig,
        availability: "missing",
        problems: { errors: 0, warnings: 0, sample: [] },
      } as RigDetail,
    ],
  ])("gives undefined for %s", (_label, input, value) => {
    expect(continueModel(input, value, { nodes: {} })).toBeUndefined();
  });
});

describe("courseProgress", () => {
  it.each([
    [profileRig({ unseen: 4 }, 4), { read: 0, total: 4 }],
    [profileRig({ unseen: 1, studied: 2, checked: 1 }, 4), { read: 3, total: 4 }],
    [profileRig({ unseen: 0, applied: 4 }, 4), { read: 4, total: 4 }],
    [profileRig({ unseen: 9 }, 4), { read: 0, total: 4 }],
    [profileRig({}, 0), { read: 0, total: 0 }],
  ])("%#: %o", (value, expected) => {
    expect(courseProgress(value)).toEqual(expected);
  });
});

describe("courseTint", () => {
  const yes = () => true;
  const no = () => false;
  it("uses the accent when the theme accepts it", () => {
    expect(courseTint({ accent: "#3366cc" }, 3, yes)).toEqual({
      kind: "accent",
      accent: "#3366cc",
    });
  });
  it.each([
    [0, "yellow"],
    [1, "mint"],
    [2, "coral"],
    [3, "lilac"],
    [4, "sky"],
    [5, "yellow"],
    [11, "mint"],
  ])("cycles the five tones: index %i → %s", (index, tone) => {
    expect(courseTint({ accent: "#3366cc" }, index, no)).toEqual({ kind: "tone", tone });
    expect(courseTint({ accent: undefined }, index, yes)).toEqual({ kind: "tone", tone });
  });
});
