import { describe, expect, it } from "vitest";
import {
  createMemoryReader,
  curriculumNodeSchema,
  expectedLayer,
  loadRig,
  nextPhase,
  phaseStates,
  rigCoverage,
} from "../../src/index.js";
import { edit, paperRigFiles } from "../helpers/rig-files.js";

describe("coverage", () => {
  it.each([
    ["concept", false, [true, true, true, true, true]],
    ["overview", false, [true, false, false, false, false]],
    ["boss", false, [false, false, false, false, false]],
    ["concept", true, [false, false, false, false, false]],
  ] as const)("applies levels to %s (retired: %s)", (role, retired, expected) => {
    const node = curriculumNodeSchema.parse({ id: "test", title: "Test", role, retired });
    expect(expected.map((_, i) => expectedLayer(node, `L${i}`))).toEqual(expected);
  });

  it("counts the paper rig's active layers, overlays and questions", async () => {
    const { rig } = await loadRig(createMemoryReader(await paperRigFiles("aws-mini")));
    if (rig === undefined) throw new Error("fixture did not load");
    const coverage = rigCoverage(rig);
    const nodes = coverage.tracks.flatMap((track) => track.nodes);
    const node = (id: string) => nodes.find((entry) => entry.id === id);
    expect(node("vpc-basics")).toMatchObject({
      levels: { L0: "draft", L1: "draft" },
      bridges: { azure: "draft" },
      followUps: { L0: 2, L1: 2 },
      cards: { rows: 2, carded: 1 },
    });
    expect(node("subnets-and-routing")?.levels.L1).toBe("none");
    expect(node("networking-overview")?.levels.L1).toBe("n/a");
    expect(
      nodes.filter(({ role }) => role === "boss").every(({ levels }) => levels.L0 === "n/a"),
    ).toBe(true);
    expect(node("nat-gateways")).toBeUndefined();
    expect(coverage.totals).toEqual({
      levels: {
        L0: { expected: 5, written: 5, reviewed: 1 },
        L1: { expected: 3, written: 1, reviewed: 0 },
      },
      bridges: { azure: { expected: 3, written: 3, reviewed: 0 } },
      cards: { rows: 2, carded: 1, rowsWithoutId: 0 },
      scenarios: { bosses: 2, withEnough: 0 },
      drafts: 8,
      uncitedBeats: 0,
    });
  });

  it("counts invalid metadata as draft and optional uncited beats", async () => {
    const files = edit(
      await paperRigFiles("swimming-mini"),
      "nodes/side-breathing/L0.md",
      "status: draft",
      "status: invalid",
    );
    const { rig } = await loadRig(createMemoryReader(files));
    if (rig === undefined) throw new Error("fixture did not load");
    const coverage = rigCoverage(rig);
    expect(
      coverage.tracks.flatMap(({ nodes }) => nodes).find(({ id }) => id === "side-breathing")
        ?.levels.L0,
    ).toBe("draft");
    expect(coverage.totals.uncitedBeats).toBeGreaterThan(0);
  });

  it("finds the next author phase and reports unregistered ops", async () => {
    const { rig } = await loadRig(createMemoryReader(await paperRigFiles("aws-mini")));
    if (rig === undefined) throw new Error("fixture did not load");
    const coverage = rigCoverage(rig);
    const states = phaseStates(rig, coverage, { availableOps: ["author"] });
    expect(states).toMatchObject([
      { id: "l0-all", state: "done", done: 5, total: 5 },
      { id: "l1-networking", state: "partial", done: 1, total: 2 },
      { id: "networking-bosses", state: "unsupported", reason: "needs rig assess" },
    ]);
    expect(nextPhase(states)?.id).toBe("l1-networking");
    expect(phaseStates(rig, coverage, { availableOps: ["author", "assess"] })[2]?.state).toBe(
      "partial",
    );
    expect(nextPhase([])).toBeUndefined();
  });

  it("waits for expected cards layers and scenario prerequisites", async () => {
    const loaded = await loadRig(createMemoryReader(await paperRigFiles("aws-mini")));
    if (loaded.rig === undefined) throw new Error("fixture did not load");
    const rig = {
      ...loaded.rig,
      manifest: {
        ...loaded.rig.manifest,
        phases: [
          {
            id: "cards-zero",
            title: "Cards",
            op: "assess" as const,
            args: { what: "cards" as const, tracks: ["compute"], level: "L0" },
          },
          {
            id: "cards-wait",
            title: "Cards",
            op: "assess" as const,
            args: { what: "cards" as const, tracks: ["compute"], level: "L1" },
          },
          {
            id: "boss-wait",
            title: "Boss",
            op: "assess" as const,
            args: { what: "scenarios" as const, tracks: ["compute"], level: "L1" },
          },
        ],
      },
    };
    expect(phaseStates(rig, rigCoverage(rig), { availableOps: ["assess"] })).toMatchObject([
      { state: "done", done: 0, total: 0 },
      { state: "waiting", done: 0, total: 0, reason: "waiting for layers" },
      { state: "waiting", done: 0, total: 1, reason: "waiting for L1 layers" },
    ]);
  });

  it("counts waiting units and bridge units independently", async () => {
    const files = await paperRigFiles("aws-mini");
    delete files["nodes/vpc-basics/L1.md"];
    delete files["nodes/vpc-basics/L0.md"];
    delete files["nodes/subnets-and-routing/L0.md"];
    delete files["nodes/instance-basics/bridges/azure.md"];
    const { rig: loaded } = await loadRig(createMemoryReader(files));
    if (loaded === undefined) throw new Error("fixture did not load");
    const rig = {
      ...loaded,
      manifest: {
        ...loaded.manifest,
        phases: [
          ...loaded.manifest.phases,
          {
            id: "bridge-compute",
            title: "Bridge",
            op: "author" as const,
            args: { level: "L0", tracks: ["compute"], bridgesOnly: true },
          },
        ],
      },
    };
    const states = phaseStates(rig, rigCoverage(rig), { availableOps: ["author"] });
    expect(states[1]).toMatchObject({
      state: "waiting",
      waiting: 2,
      total: 2,
      reason: "waiting for L0",
    });
    expect(states[3]).toMatchObject({ state: "pending", done: 0, total: 1 });
  });
});
