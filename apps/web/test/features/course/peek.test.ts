import { expect, it } from "vitest";
import { laneLayout } from "../../../src/features/course/layout.js";
import { peekModel } from "../../../src/features/course/peek.js";
import { detail } from "../../support/fake-api.js";
import { required } from "./fixture.js";

const layout = laneLayout({ ...detail, levels: detail.manifest.levels, mastery: {} });
const b = required(required(layout.lanes[0]).blocks[0]);
it.each([
  ["next", "Start lesson"],
  ["new", "Start lesson"],
  ["read", "Read again"],
  ["hidden", "Open anyway"],
  ["challenge", "Open challenge"],
] as const)("offers %s", (state, label) => {
  const model = peekModel({ ...b, state, mastery: "applied" }, layout, "c");
  expect(model.cta?.label).toBe(label);
  if (state === "challenge") expect(model.status).toBe("Challenge · Passed");
});
it("orders prerequisites and masks hidden names", () => {
  const block = { ...b, requires: ["z", b.id] };
  delete block.firstDepth;
  const model = peekModel(
    block,
    {
      ...layout,
      lanes: [{ ...required(layout.lanes[0]), blocks: [b, { ...b, id: "z", state: "hidden" }] }],
    },
    "c",
  );
  expect(model.buildsOn).toEqual([b.title, "A hidden topic"]);
  expect(model.cta).toBeUndefined();
  expect(model.message).toBe("Not written yet.");
});
