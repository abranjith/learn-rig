import { planEditRequestSchema } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import {
  editBlocked,
  focusAfter,
  type PlanEditIntent,
  toPlanEditArgs,
} from "../../../src/features/plan/edits.js";
import { chapter, part, plan, site, topic, web } from "./fixture.js";

const url = "https://docs.example.org/soil-a";

describe("toPlanEditArgs", () => {
  it.each<[PlanEditIntent, object]>([
    [
      { type: "remove-topic", topic: "soil" },
      { type: "remove-topic", topic: "soil" },
    ],
    [
      { type: "remove-chapter", chapter: "two" },
      { type: "remove-chapter", chapter: "two" },
    ],
    [
      { type: "move-topic", topic: "soil", by: 1 },
      { type: "order-topics", chapter: "one", topics: ["intro", "water", "soil", "trial"] },
    ],
    [
      { type: "move-topic", topic: "water", by: -1 },
      { type: "order-topics", chapter: "one", topics: ["intro", "water", "soil", "trial"] },
    ],
    [
      { type: "move-chapter", chapter: "two", by: -1 },
      { type: "order-chapters", chapters: ["two", "one"] },
    ],
    [
      { type: "move-part", part: "first", by: 1 },
      { type: "order-parts", parts: ["second", "first"] },
    ],
    [
      { type: "remove-part", part: "second" },
      { type: "remove-part", part: "second" },
    ],
    [
      { type: "drop-depth", chapter: "one", level: "L1" },
      { type: "drop-depth", chapter: "one", level: "L1" },
    ],
    [
      { type: "block-site", site: "docs.example.org" },
      { type: "block-site", site: "docs.example.org" },
    ],
    [
      { type: "allow-site", site: "new.example.org" },
      { type: "allow-site", site: "new.example.org" },
    ],
    [
      { type: "add-page", topic: "soil", url },
      { type: "add-page", topic: "soil", url },
    ],
    [
      { type: "remove-page", topic: "soil", url },
      { type: "remove-page", topic: "soil", url },
    ],
  ])("turns %j into one valid edit", (intent, edit) => {
    const args = toPlanEditArgs(intent, plan);
    expect(args).toEqual({ edits: [edit] });
    expect(planEditRequestSchema.safeParse(args).success).toBe(true);
  });

  it("keeps the order when there is nowhere to go", () => {
    expect(toPlanEditArgs({ type: "move-part", part: "first", by: -1 }, plan).edits[0]).toEqual({
      type: "order-parts",
      parts: ["first", "second"],
    });
  });
});

describe("editBlocked", () => {
  const done = { ...plan, status: "approved" as const };
  const started = {
    ...done,
    parts: [part("first", { started: true }), part("second"), part("third")],
  };
  const cited = {
    ...plan,
    siteAccess: [
      site("a.example.org", { citedBy: [{ topic: "soil", title: "Soil", level: "L0" }] }),
    ],
  };
  const single = { ...plan, chapters: [chapter("one", [topic("only")])] };
  const written = {
    ...plan,
    chapters: [
      chapter("one", [topic("a", { written: true }), topic("b")]),
      chapter("two", [topic("c")]),
    ],
  };
  const full = {
    ...plan,
    chapters: [
      chapter("one", [topic("a", { sources: Array.from({ length: 12 }, () => web("x")) })]),
    ],
  };
  it.each<[string, PlanEditIntent, typeof plan, ReturnType<typeof editBlocked>]>([
    ["a topic of a draft", { type: "remove-topic", topic: "soil" }, plan, undefined],
    ["an overview", { type: "remove-topic", topic: "intro" }, plan, "fixed"],
    ["the last topic", { type: "remove-topic", topic: "only" }, single, "fixed"],
    ["a written topic", { type: "remove-topic", topic: "a" }, written, "written"],
    ["a topic that is gone", { type: "remove-topic", topic: "x" }, plan, "fixed"],
    ["an approved topic", { type: "remove-topic", topic: "soil" }, done, "approved"],
    ["above the overview", { type: "move-topic", topic: "soil", by: -1 }, plan, "fixed"],
    ["below the challenge", { type: "move-topic", topic: "water", by: 1 }, plan, "fixed"],
    ["between topics", { type: "move-topic", topic: "soil", by: 1 }, plan, undefined],
    ["the first chapter up", { type: "move-chapter", chapter: "one", by: -1 }, plan, "fixed"],
    ["a chapter down", { type: "move-chapter", chapter: "one", by: 1 }, plan, undefined],
    ["the last chapter", { type: "remove-chapter", chapter: "one" }, single, "fixed"],
    ["a written chapter", { type: "remove-chapter", chapter: "one" }, written, "written"],
    ["the first depth", { type: "drop-depth", chapter: "one", level: "L0" }, plan, "fixed"],
    ["a deeper depth", { type: "drop-depth", chapter: "one", level: "L1" }, plan, undefined],
    ["a depth not planned", { type: "drop-depth", chapter: "two", level: "L1" }, plan, "fixed"],
    ["a started part", { type: "remove-part", part: "first" }, started, "started"],
    ["past a started part", { type: "move-part", part: "second", by: -1 }, started, "started"],
    ["a later part", { type: "move-part", part: "second", by: 1 }, started, undefined],
    ["the last part down", { type: "move-part", part: "third", by: 1 }, started, "fixed"],
    ["a cited site", { type: "block-site", site: "a.example.org" }, cited, "cited"],
    ["a free site", { type: "block-site", site: "docs.example.org" }, plan, undefined],
    ["a page", { type: "add-page", topic: "soil", url }, done, undefined],
    ["a page for a challenge", { type: "add-page", topic: "trial", url }, plan, "fixed"],
    ["a thirteenth page", { type: "add-page", topic: "a", url }, full, "fixed"],
    ["removing a page", { type: "remove-page", topic: "soil", url }, done, undefined],
  ])("%s", (_name, intent, given, expected) => {
    expect(editBlocked(intent, given)).toBe(expected);
  });
});

describe("focusAfter", () => {
  it("prefers the item, then its neighbour, then the section", () => {
    expect(focusAfter({ type: "remove-topic", topic: "soil" }, plan)).toEqual([
      "plan-menu-topic-soil",
      "plan-menu-topic-water",
      "plan-chapters",
    ]);
    expect(focusAfter({ type: "remove-part", part: "second" }, plan)).toEqual([
      "plan-menu-part-second",
      "plan-menu-part-first",
      "plan-build-order",
    ]);
    expect(focusAfter({ type: "remove-page", topic: "soil", url }, plan)).toEqual([
      "plan-source-soil-soil-a",
      "plan-source-soil-soil-b",
      "plan-add-page-soil",
      "plan-menu-topic-soil",
      "plan-changes",
      "plan-chapters",
    ]);
    expect(focusAfter({ type: "remove-new", id: "kits" }, plan)).toEqual([
      "plan-changes",
      "plan-approval",
    ]);
  });
});
