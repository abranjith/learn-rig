import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/api/client.js";
import { refusedCodes, taskFailure } from "../../../src/features/plan/failure.js";
import { shortList } from "../../../src/features/plan/short-list.js";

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
