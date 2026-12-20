import { expect, it } from "vitest";
import { hiddenLabel, masteryLegend } from "../../../src/copy/map.js";
import { cachedMapLayout, layoutMap } from "../../../src/features/map/layout.js";
import { mapModel } from "../../../src/features/map/map-model.js";
import { detail } from "../../support/fake-api.js";

it("drops retired nodes and their edges and applies coverage and mastery", () => {
  const active = mapModel(
    detail.curriculum,
    detail.coverage,
    new Map([["first-topic", "retained"]]),
  );
  expect(active.groups).toEqual([{ id: "track-one", title: "First track" }]);
  expect(active.nodes).toHaveLength(1);
  expect(active.nodes[0]).toMatchObject({
    id: "first-topic",
    mastery: "retained",
    written: ["L0"],
  });
  expect(active.edges).toEqual([]);
  expect(mapModel(detail.curriculum, detail.coverage, new Map()).nodes[0]?.mastery).toBe("unseen");
});

it("lays out track groups and children deterministically", async () => {
  const model = mapModel(detail.curriculum, detail.coverage, new Map());
  const layout = await layoutMap(model);
  expect(layout).toEqual(await layoutMap(model));
  const [group, topic] = layout.nodes;
  expect(topic?.parentId).toBe(group?.id);
  expect(topic?.position.y).toBeGreaterThan(0);
  expect((topic?.position.x ?? 0) + (topic?.width ?? 0)).toBeLessThan(group?.width ?? 0);
  expect(cachedMapLayout(model)).toBe(cachedMapLayout(structuredClone(model)));
});
it("labels hidden topics and orders mastery", () => {
  expect(hiddenLabel).toBe("Hidden topic. Explore to reveal.");
  expect(masteryLegend).toBe("New · Read · Answered · Remembered · Mastered");
});
