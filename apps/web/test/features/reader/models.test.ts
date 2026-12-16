import { expect, it } from "vitest";
import { nextNode } from "../../../src/features/reader/next-node.js";
import { sourceEntry } from "../../../src/features/reader/sources.js";
import { detail, layer } from "../../support/fake-api.js";

it("skips retired and unwritten topics and ends at the last written topic", () => {
  expect(nextNode(detail, "first-topic")).toBeUndefined();
  const rig = structuredClone(detail);
  const first = rig.curriculum.tracks[0];
  const covered = rig.coverage.tracks[0];
  const topic = first?.nodes[0];
  const cells = covered?.nodes[0];
  if (!first || !covered || !topic || !cells) throw new Error("Expected a covered topic");
  rig.curriculum.tracks.push({
    ...first,
    id: "next-track",
    nodes: [
      { ...topic, id: "boss-topic", role: "boss" },
      { ...topic, id: "unwritten-topic" },
      { ...topic, id: "second-topic" },
    ],
  });
  rig.coverage.tracks.push({
    ...covered,
    id: "next-track",
    nodes: [{ ...cells, id: "second-topic" }],
  });
  expect(nextNode(rig, "first-topic")).toMatchObject({ id: "second-topic", level: "L0" });
  expect(nextNode(rig, "second-topic")).toBeUndefined();
});

it("maps each source type and filters non-HTTPS URLs", () => {
  const source = layer.sources[0];
  if (!source) throw new Error("Expected a fixture source");
  expect(sourceEntry(source)).toMatchObject({
    kind: "web",
    title: "example.org/chapter",
    href: "https://example.org/chapter",
  });
  expect(sourceEntry({ ...source, url: "http://example.org" }).href).toBeUndefined();
  expect(
    sourceEntry({ ...source, via: { type: "mcp", source: "manual", tool: "lookup" } }).title,
  ).toBe("reference · lookup");
  expect(
    sourceEntry({ ...source, via: { type: "local", source: "manual" }, label: "manual.txt" }).title,
  ).toBe("manual.txt");
});
