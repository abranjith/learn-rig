import { expect, it } from "vitest";
import { laneLayout } from "../../../src/features/course/layout.js";
import { detail } from "../../support/fake-api.js";
import { required } from "./fixture.js";

// Mirror packages/store/test/ledger/events.test.ts (suggestNextNodes).
const nodes = ["intro", "one", "empty", "boss"].map((id, i) => ({
  id,
  title: id,
  role: i === 0 ? ("overview" as const) : i === 3 ? ("boss" as const) : ("concept" as const),
  requires: i === 1 ? ["intro"] : [],
  retired: false,
  summary: "secret",
}));
const input = {
  levels: detail.manifest.levels,
  curriculum: { ...detail.curriculum, tracks: [{ id: "a", title: "A", retired: false, nodes }] },
  coverage: {
    ...detail.coverage,
    tracks: [
      {
        id: "a",
        title: "A",
        nodes: nodes
          .filter((n) => n.id !== "empty")
          .map((n) => ({ ...required(detail.coverage.tracks[0]?.nodes[0]), id: n.id })),
      },
    ],
  },
  mastery: {},
};
it.each([
  [[], "intro"],
  [["intro"], "one"],
  [["intro", "one"], undefined],
] as const)("suggests after %j", (ids, expected) => {
  expect(
    laneLayout({ ...input, mastery: Object.fromEntries(ids.map((id) => [id, "studied" as const])) })
      .upNext,
  ).toBe(expected);
});
it("resolves precedence and counts only active lessons", () => {
  const data = {
    ...input,
    mastery: { intro: "studied" as const },
    revealed: { intro: false, one: false, boss: false },
  };
  const layout = laneLayout(data);
  expect(layout).toEqual(laneLayout(data));
  expect(layout.summary).toEqual({ read: 1, total: 3 });
  expect(layout.lanes[0]?.blocks.map((b) => b.state)).toEqual([
    "hidden",
    "next",
    "new",
    "challenge",
  ]);
  expect(layout.lanes[0]?.blocks[0]).toMatchObject({ title: "" });
  expect(layout.lanes[0]?.blocks[0]).not.toHaveProperty("summary");
  expect(layout.connectors.map((e) => [e.kind, e.done])).toEqual([
    ["sequence", true],
    ["sequence", false],
    ["sequence", false],
  ]);
  expect(laneLayout({ ...input, mastery: data.mastery }).lanes[0]?.blocks[0]?.state).toBe("read");
});
it.each([8, 9])("filters removed items and limits %i prerequisites", (count) => {
  const track = required(input.curriculum.tracks[0]);
  const tracks = [
    { ...track, retired: true },
    track,
    ...Array.from({ length: count }, (_, i) => ({
      ...track,
      id: String(i),
      nodes: [
        { ...required(nodes[1]), id: `n${i}`, requires: ["intro", "gone"] },
        { ...required(nodes[1]), id: "gone", retired: true },
      ],
    })),
  ];
  const { connectors, lanes } = laneLayout({
    ...input,
    curriculum: { ...input.curriculum, tracks },
  });
  expect(lanes.length).toBe(count + 1);
  expect(lanes[5]?.tone).toBe("yellow");
  expect(lanes[1]?.blocks).toHaveLength(1);
  expect(connectors.filter((e) => e.kind === "prerequisite").map((e) => e.visibility)).toEqual(
    Array(count).fill(count === 8 ? "always" : "focus"),
  );
});
it("skips unwritten prerequisites and blocked topics", () => {
  expect(
    laneLayout({
      ...input,
      coverage: {
        ...input.coverage,
        tracks: input.coverage.tracks.map((t) => ({ ...t, nodes: t.nodes.slice(1) })),
      },
    }).upNext,
  ).toBeUndefined();
});
