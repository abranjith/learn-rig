import { expect, it } from "vitest";
import { courseWebAccess, type Rig } from "../../src/index.js";

it.each([
  ["web", false, false, false, "live"],
  ["web", true, false, false, "provided"],
  ["web", false, true, false, "provided"],
  ["web", true, true, true, "live"],
  ["local", true, true, false, "live"],
  ["none", true, true, false, "live"],
] as const)(
  "selects access for %s, local %s, MCP %s, retired %s",
  (type, local, mcp, retired, expected) => {
    const rig = {
      manifest: { sourcePolicy: { local: local ? ["notes"] : [], mcp: mcp ? ["docs"] : [] } },
      curriculum: { tracks: [{ nodes: [{ id: "a", retired }] }] },
      content: new Map([["a", { planned: type === "none" ? [] : [{ via: { type } }] }]]),
    } as unknown as Rig;
    expect(courseWebAccess(rig)).toBe(expected);
    expect(courseWebAccess({ ...rig, research: {} } as Rig)).toBe(
      local || mcp ? "provided" : "live",
    );
  },
);
