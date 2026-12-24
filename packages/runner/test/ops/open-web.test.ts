import type { SourcePolicy } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import { describe, expect, it } from "vitest";
import { OPEN_WEB_OPS } from "../../src/agent/types.js";
import { capabilitiesOf, localFolders } from "../../src/ops/access.js";
import { gradeOp } from "../../src/ops/grade.js";
import { OPS } from "../../src/ops/registry.js";
import type { AgentOpDefinition } from "../../src/ops/types.js";
import { buildSandboxProfile } from "../../src/profile/build-profile.js";

/**
 * What every agent op may reach, in every mode. A new op, or a mode an op chooses its access by,
 * must be added here on purpose.
 */

/** The modes of ops that choose their access per run. */
const MODES: Readonly<Record<string, Readonly<Record<string, object>>>> = {
  new: {
    "with research": { research: true, avoid: [] },
    "without research": { research: false, avoid: [] },
  },
  revise: {
    "a proposed plan": { note: "More on wind" },
    "a proposed plan without research": { note: "More on wind", noResearch: true },
    "an approved course": { note: "More on wind" },
    "an approved course without research": { note: "More on wind", noResearch: true },
  },
  research: {
    open: { mode: "open", redo: false },
    "in the notes": { mode: "notes", redo: false },
    "open for waiting changes": { mode: "open", redo: false, pending: true },
    "in the notes for waiting changes": { mode: "notes", redo: false, pending: true },
  },
};
/** Runs that search the open web. */
const OPEN_RUNS = [
  "new with research",
  "research open",
  "research open for waiting changes",
  "revise a proposed plan",
  "revise an approved course",
];

/** Everything a course can allow, so nothing is missing by accident. */
const POLICY: SourcePolicy = {
  local: ["my-notes"],
  mcp: ["my-server"],
  web: { domains: ["docs.example.com"], search: true },
};
const added = { addedAt: "2026-12-12T00:00:00.000Z" };
const REGISTRY: SourceRegistry = {
  "my-notes": { type: "local", root: "/sources/notes", ...added },
  "my-server": {
    type: "mcp",
    readTools: [],
    server: { id: "my-server", transport: "stdio", command: "notes", args: [], env: {} },
    ...added,
  },
};

const agentOps = [...Object.values(OPS), gradeOp].flatMap((op) =>
  "capabilities" in op ? [op as unknown as AgentOpDefinition<object>] : [],
);
const runs = agentOps.flatMap((op) =>
  Object.entries(MODES[op.name] ?? { "": {} }).map(([mode, args]) => {
    const status = mode.startsWith("an approved course") ? "approved" : "proposed";
    const head = { manifest: { sourcePolicy: POLICY }, curriculum: { status } } as never;
    const capabilities = capabilitiesOf(op, { args, head });
    const policy = op.policyFor?.({ args, head }, POLICY) ?? POLICY;
    const built = buildSandboxProfile(capabilities, policy, REGISTRY, "/stage", "posix");
    if ("problems" in built) throw new Error("the profile was not built");
    const folders = localFolders(op, { args, head }, REGISTRY);
    return { run: `${op.name} ${mode}`.trim(), op, capabilities, folders, ...built };
  }),
);

describe("what a run may reach", () => {
  it("every op that chooses its access per run is in the table", () => {
    const choosing = agentOps.filter((op) => op.capabilitiesFor !== undefined);
    expect(choosing.map(({ name }) => name).sort()).toEqual(Object.keys(MODES).sort());
  });

  it("only these runs search the open web, and only planning ops may ever do", () => {
    expect(OPEN_WEB_OPS).toEqual(["new", "revise", "research"]);
    const open = runs.filter(({ capabilities }) => capabilities.openWeb);
    expect(open.map(({ run }) => run).sort()).toEqual(OPEN_RUNS);
    for (const { op } of open) {
      expect(OPEN_WEB_OPS).toContain(op.name);
    }
  });

  it.each(runs)("$run never has the open web and a private source", (entry) => {
    const { profile, capabilities, folders } = entry;
    const isPrivate =
      profile.localSources.length + profile.mcpServers.length + folders.length > 0 ||
      capabilities.sources;
    expect(profile.web.open && isPrivate).toBe(false);
    if (profile.web.open) {
      expect(profile.web.fetchDomains).toEqual([]);
    }
  });

  it("the run in the learner's notes has no web at all", () => {
    const notes = runs.filter(({ run }) => run.startsWith("research in the notes"));
    expect(notes).toHaveLength(2);
    for (const { profile } of notes) {
      expect(profile.web).toEqual({ fetchDomains: [], search: false, open: false });
      expect(profile.localSources).toHaveLength(1);
      expect(profile.mcpServers).toHaveLength(1);
    }
  });
});
