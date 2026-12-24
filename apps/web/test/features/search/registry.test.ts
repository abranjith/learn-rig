import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findBannedTerms } from "../../../../../scripts/checks/match-vocabulary.ts";
import { glossary } from "../../../src/copy/glossary.js";
import { rankItems } from "../../../src/features/search/rank.js";
import {
  ACTION_IDS,
  courseEntries,
  courseToolEntries,
  REGISTRY,
  visibleEntries,
  wordEntries,
} from "../../../src/features/search/registry.js";
import { parseSearchType } from "../../../src/features/search/types.js";
import * as paths from "../../../src/routes/paths.js";
import { rig } from "../../support/fake-api.js";

const { banned } = JSON.parse(readFileSync("scripts/checks/config/vocabulary.json", "utf8"));

describe("REGISTRY", () => {
  it("has unique ids", () => {
    const ids = REGISTRY.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(REGISTRY.map((entry) => [entry.id, entry] as const))(
    "%s sets exactly one of target and action, never confirm, and plain words",
    (_id, entry) => {
      expect((entry.target === undefined) !== (entry.action === undefined)).toBe(true);
      if (entry.target !== undefined) {
        expect(entry.kind).not.toBe("action");
        expect(entry.target.startsWith("/")).toBe(true);
        expect(entry.target.startsWith("//")).toBe(false);
      }
      if (entry.action !== undefined) {
        expect(entry.kind).toBe("action");
        expect(ACTION_IDS).toContain(entry.action);
      }
      expect(entry.confirm).toBe(false);
      for (const text of [entry.title, entry.description, ...entry.keywords])
        expect(findBannedTerms(text, banned), text).toEqual([]);
      expect(entry.title.length).toBeGreaterThan(0);
    },
  );

  it("offers every action and the listed pages", () => {
    expect(new Set(REGISTRY.flatMap((entry) => entry.action ?? []))).toEqual(new Set(ACTION_IDS));
    expect(REGISTRY.flatMap((entry) => entry.target ?? [])).toEqual([
      paths.home(),
      paths.review(),
      paths.journey(),
      "/journey#stickers",
      paths.activity(),
      paths.settings(),
      "/settings#words",
    ]);
  });

  it.each([
    [
      { theme: "system", calm: false },
      ["action-theme-paper", "action-theme-graphite", "action-game-off"],
    ],
    [
      { theme: "light", calm: true },
      ["action-theme-graphite", "action-theme-system", "action-game-on"],
    ],
    [
      { theme: "dark", calm: false },
      ["action-theme-paper", "action-theme-system", "action-game-off"],
    ],
  ])(
    "in state %o hides the current theme and the game toggle that doesn't apply",
    (state, shown) => {
      const ids = visibleEntries(state).map((entry) => entry.id);
      const toggles = ids.filter((id) => /theme|game/.test(id));
      expect(toggles).toEqual(shown);
      expect(ids).toContain("page-home");
    },
  );
});

describe("lesson mode actions", () => {
  it.each([
    [undefined, "action-lesson-step"],
    ["scroll" as const, "action-lesson-step"],
    ["step" as const, "action-lesson-scroll"],
  ])("with lessons in %s mode offers %s only", (lessonMode, shown) => {
    const ids = visibleEntries({
      theme: "system",
      calm: false,
      ...(lessonMode ? { lessonMode } : {}),
    })
      .map((entry) => entry.id)
      .filter((id) => id.startsWith("action-lesson"));
    expect(ids).toEqual([shown]);
  });
});

describe("course and word entries", () => {
  it("builds course entries sorted by title with chapters or availability", () => {
    const entries = courseEntries([
      { ...rig, uuid: "b", title: "Zebra", counts: { tracks: 1, nodes: 2, layers: 3 } },
      { ...rig, uuid: "a", title: "Apple", availability: "missing" },
      { ...rig, uuid: "c", title: "Mango" },
    ]);
    expect(entries.map((entry) => entry.title)).toEqual(["Apple", "Mango", "Zebra"]);
    expect(entries.map((entry) => entry.description)).toEqual([
      "Folder missing",
      "0 chapters",
      "1 chapter",
    ]);
    expect(entries[0]?.target).toBe(paths.course("a"));
    expect(entries[0]?.keywords).toEqual([rig.id]);
    expect(entries.map((entry) => entry.available)).toEqual([false, true, true]);
  });

  it("builds word entries from the glossary", () => {
    const words = wordEntries([
      { id: "x", term: "Chapter", meaning: "A group.", cli: "track", aliases: ["Section"] },
      { id: "y", term: "Topic", meaning: "One idea." },
    ]);
    expect(words[0]).toMatchObject({
      title: "Chapter",
      description: "A group.",
      keywords: ["Section"],
    });
    expect(words[1]?.keywords).toEqual([]);
    expect(wordEntries(glossary)).toHaveLength(glossary.length);
  });
});

describe("search paths and types", () => {
  it.each([
    [undefined, undefined, "/search"],
    ["review", undefined, "/search?q=review"],
    ["a b&c", "words", "/search?q=a+b%26c&type=words"],
    ["x", "all", "/search?q=x"],
  ])("search(%s, %s) is %s", (q, type, expected) => {
    expect(paths.search(q, type)).toBe(expected);
  });

  it("builds the action targets", () => {
    expect(paths.reviewStart()).toBe("/review?start=1");
    expect(paths.homeAddCourse()).toBe("/?add=course");
    expect(paths.words()).toBe("/settings#words");
  });

  it.each([
    ["lessons", "lessons"],
    ["words", "words"],
    ["bogus", "all"],
    ["", "all"],
    [null, "all"],
    [undefined, "all"],
  ])("parses %s as %s", (value, expected) => {
    expect(parseSearchType(value)).toBe(expected);
  });
});

it("offers the tools, the plan and six confirmation targets per available course", () => {
  const entries = courseToolEntries([rig, { ...rig, availability: "missing" }]);
  expect(entries).toHaveLength(8);
  expect(entries.filter((e) => e.confirm)).toHaveLength(6);
  for (const entry of entries) {
    expect(entry.target).toMatch(/^\/courses\//);
    expect(entry.action).toBeUndefined();
    expect(entry.keywords).toContain(rig.id);
    expect(findBannedTerms(entry.title, banned)).toEqual([]);
  }
});

it.each(["plan", "approve", "outline", "sources", "build"])("finds a course's plan by %s", (q) => {
  const items = rankItems(q, [], { courses: [], pages: courseToolEntries([rig]), words: [] });
  const targets = items.flatMap(({ item }) => (item.type === "pages" ? [item.entry.target] : []));
  expect(targets).toContain(paths.coursePlan(rig.uuid));
});
