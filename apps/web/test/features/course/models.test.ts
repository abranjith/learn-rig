import { expect, it } from "vitest";
import { laneLayout } from "../../../src/features/course/layout.js";
import { courseSummary } from "../../../src/features/course/models.js";
import { parseCourseView } from "../../../src/features/course/types.js";
import { detail } from "../../support/fake-api.js";

it("defaults to map and omits absent challenges", () => {
  expect(["list", "bogus", null].map(parseCourseView)).toEqual(["list", "map", "map"]);
  const layout = laneLayout({ ...detail, levels: detail.manifest.levels, mastery: {} });
  expect(courseSummary(layout)).toEqual({ topicsRead: 0, topicsTotal: 1 });
  expect(courseSummary(layout, { counts: { passed: 0, bosses: 0 } })).toEqual(
    courseSummary(layout),
  );
  expect(courseSummary(layout, { counts: { passed: 1, bosses: 2 } }).challenges).toEqual({
    passed: 1,
    total: 2,
  });
});
