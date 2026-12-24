import type { Change } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/api/client.js";
import { changeText, shortList } from "../../../src/features/plan/describe-change.js";
import { refusedCodes, taskFailure } from "../../../src/features/plan/failure.js";
import { plan } from "./fixture.js";

const node = { id: "roots", title: "Roots", role: "concept", tags: [], aliases: [], requires: [] };
const add = { type: "add", track: "one", node } as Change;

describe("changeText", () => {
  it.each<[Change, string]>([
    [add, "Add “Roots” to Chapter one"],
    [{ type: "retire", id: "soil" }, "Remove “Topic soil”"],
    [
      { type: "rename", id: "soil", newId: "earth", title: "Earth" },
      "Rename “Topic soil” to “Earth”",
    ],
    [{ type: "rename", id: "soil", newId: "earth" }, "Change the web address of “Topic soil”"],
    [{ type: "move", id: "soil", toTrack: "two" }, "Move “Topic soil” to Chapter two"],
    [
      { type: "reorder", track: "one", order: ["soil"] },
      "Change the order of topics in Chapter one",
    ],
    [{ type: "requires", id: "soil", requires: [] }, "Change what to learn before “Topic soil”"],
  ])("words %j", (change, text) => expect(changeText(change, plan)).toBe(text));

  it("knows a topic that the same changes add or rename", () => {
    const move = { type: "move", id: "roots", toTrack: "two" } as const;
    expect(changeText(move, plan, [add])).toBe("Move “Roots” to Chapter two");
    const renames: Change[] = [
      add,
      { type: "rename", id: "roots", newId: "deep-roots", title: "Deep roots" },
      { type: "rename", id: "soil", newId: "earth" },
    ];
    expect(changeText({ type: "retire", id: "deep-roots" }, plan, renames)).toBe(
      "Remove “Deep roots”",
    );
    expect(changeText({ type: "retire", id: "earth" }, plan, renames)).toBe("Remove “Topic soil”");
  });

  it("falls back to words, never to a command line", () => {
    expect(changeText({ type: "retire", id: "old-topic" }, plan)).toBe("Remove “old topic”");
  });
});

describe("shortList", () => {
  it.each([
    [["a"], "a"],
    [["a", "b", "c"], "a, b, c"],
    [["a", "b", "c", "d", "e"], "a, b, c and 2 more"],
  ])("%j", (names, text) => expect(shortList(names)).toBe(text));
});

describe("taskFailure", () => {
  it.each([
    [["plan.site.cited"], "That site stays, because written lessons use it.", true],
    [["plan.page.unreadable"], /could not be read, so it wasn't added/, true],
    [["plan.topic.unknown"], /The plan changed in the meantime/, true],
    [["plan.chapter.unknown"], /The plan changed in the meantime/, true],
    [["plan.part.unknown"], /The plan changed in the meantime/, true],
    [["plan.page.unknown"], /The plan changed in the meantime/, true],
    [["plan.order.mismatch"], /The plan changed in the meantime/, true],
    [["plan.part.started"], /already started/, true],
    [["plan.parts.order"], /The build order stays/, true],
    [["other.code", undefined], "Your change wasn't saved. The plan is as it was.", false],
    [["toString"], "Your change wasn't saved. The plan is as it was.", false],
    [[], "Your change wasn't saved. The plan is as it was.", false],
  ])("%j", (codes, text, known) => {
    const failure = taskFailure(codes);
    expect(failure.text).toMatch(text);
    expect(failure.known).toBe(known);
  });

  it("reads codes only from a refused edit", () => {
    const issues = [{ path: "args.edits.0", message: "x", code: "plan.part.started" }];
    expect(refusedCodes(new ApiError(409, "plan_edit_refused", "x", issues))).toEqual([
      "plan.part.started",
    ]);
    expect(refusedCodes(new ApiError(409, "rig_busy", "x"))).toBeUndefined();
    expect(refusedCodes(new Error("x"))).toBeUndefined();
  });
});
