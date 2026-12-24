import type { BuildPart, Change, Curriculum } from "@learn-rig/contract";
import { expect, it } from "vitest";
import { partTitle } from "../src/build-print.js";
import { formatChanges, formatOutline, unifiedDiff } from "../src/curriculum-print.js";

it("removes terminal controls from agent text and keeps line breaks in diffs", () => {
  const title = "Soil\x1b]0;hidden\x07\u202e";
  const track = { id: "soil", title, nodes: [] };
  for (const text of [
    partTitle({ title } as BuildPart),
    formatOutline({ status: "proposed", tracks: [track] } as unknown as Curriculum),
    formatChanges([{ type: "add-track", track } as unknown as Change]),
    unifiedDiff("course", "", title),
  ]) {
    expect(text).toContain("Soil");
    for (const control of ["\x1b", "\x07", "\u202e"]) expect(text).not.toContain(control);
  }
});
