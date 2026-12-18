import { expect, it } from "vitest";
import { createReplayRegistry } from "../src/replays.js";

it("evicts oldest, closes explicitly and expires at the boundary", () => {
  let id = 0,
    now = 0;
  const registry = createReplayRegistry({
    clock: () => now,
    newId: () => String(++id),
    ttlMs: 1,
    max: 2,
  });
  const open = () => registry.open({ rigUuid: "r", nodeId: "n", level: 0, itemIds: ["a", "b"] });
  const a = open(),
    b = open(),
    c = open();
  expect(registry.get(a)).toBeUndefined();
  expect(registry.get(b)).toBeDefined();
  registry.close(b);
  expect(registry.get(b)).toBeUndefined();
  now++;
  expect(registry.get(c)).toBeUndefined();
});
