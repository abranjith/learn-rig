import { expect, it } from "vitest";
import { deriveFog } from "../../src/game/fog.js";

it("reveals only studied nodes, overviews and open regions", () => {
  const nodes = [
    { id: "a", trackId: "1", role: "overview" },
    { id: "b", trackId: "1", role: "concept" },
    { id: "c", trackId: "1", role: "boss" },
    { id: "d", trackId: "2", role: "overview" },
    { id: "e", trackId: "2", role: "concept" },
    { id: "f", trackId: "3", role: "concept" },
  ] as const;
  expect([...deriveFog({ nodes, mastery: {} })]).toEqual(["a", "d", "f"]);
  expect([...deriveFog({ nodes, mastery: { a: "studied" } })]).toEqual(["a", "b", "c", "d", "f"]);
  expect([...deriveFog({ nodes, mastery: { b: "checked" } })]).toEqual(["a", "b", "d", "f"]);
});
