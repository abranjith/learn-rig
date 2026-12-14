import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { applyChangeSet, type Curriculum, curriculumSchema, validateRig } from "../../src/index.js";
import { check, errorsOf, paperRigFiles, type RigFiles } from "../helpers/rig-files.js";

const CURRICULUM = "curriculum.yaml";

/** aws-mini with a comment and a pending change set built from `changes` (YAML list items). */
async function withSet(changes: string): Promise<{
  files: RigFiles;
  text: string;
  curriculum: Curriculum;
}> {
  const files = await paperRigFiles("aws-mini");
  const text = `# Topic list, kept by hand.\n${files[CURRICULUM]}pendingChangeSet:\n  note: learner feedback\n  changes:\n${changes}`;
  const next = { ...files, [CURRICULUM]: text };
  const { result } = await check(next);
  const curriculum = result.rig?.curriculum;
  if (curriculum === undefined) {
    throw new Error(`curriculum did not load: ${JSON.stringify(result.diagnostics)}`);
  }
  return { files: next, text, curriculum };
}

function applied(text: string): Curriculum {
  return curriculumSchema.parse(parse(text));
}

function track(curriculum: Curriculum, id: string) {
  const found = curriculum.tracks.find((t) => t.id === id);
  if (found === undefined) {
    throw new Error(`no track ${id}`);
  }
  return found;
}

function ids(curriculum: Curriculum, trackId: string): string[] {
  return track(curriculum, trackId).nodes.map((node) => node.id);
}

function node(curriculum: Curriculum, id: string) {
  for (const t of curriculum.tracks) {
    const found = t.nodes.find((n) => n.id === id);
    if (found !== undefined) {
      return found;
    }
  }
  throw new Error(`no node ${id}`);
}

async function apply(changes: string) {
  const { text, curriculum } = await withSet(changes);
  return applyChangeSet(text, curriculum);
}

describe("applyChangeSet", () => {
  it("returns the text unchanged without a pending set", async () => {
    const files = await paperRigFiles("aws-mini");
    const { result } = await check(files);
    const curriculum = result.rig?.curriculum as Curriculum;
    const out = applyChangeSet(files[CURRICULUM] as string, curriculum);
    expect(out).toEqual({ text: files[CURRICULUM], renames: [], diagnostics: [] });
  });

  it("add with after inserts the node after it, and drops empty defaults", async () => {
    const out = await apply(
      "    - type: add\n      track: networking\n      after: vpc-basics\n      node: { id: peering, title: Peering, summary: Linking two networks. }\n",
    );
    expect(out.diagnostics).toEqual([]);
    const result = applied(out.text);
    expect(ids(result, "networking")).toEqual([
      "networking-overview",
      "vpc-basics",
      "peering",
      "subnets-and-routing",
      "nat-gateways",
      "networking-boss",
    ]);
    expect(out.text).toContain(
      "- id: peering\n        title: Peering\n        summary: Linking two networks.\n",
    );
    expect(out.text).not.toMatch(/peering[\s\S]*tags: \[\]/);
  });

  it("add without after lands just before the active boss", async () => {
    const out = await apply(
      "    - type: add\n      track: compute\n      node: { id: autoscaling, title: Autoscaling }\n",
    );
    expect(ids(applied(out.text), "compute")).toEqual([
      "compute-overview",
      "instance-basics",
      "autoscaling",
      "compute-boss",
    ]);
  });

  it("add without after goes at the end when the track has no active boss", async () => {
    const { text, curriculum } = await withSet(
      "    - type: retire\n      id: compute-boss\n    - type: add\n      track: compute\n      node: { id: autoscaling, title: Autoscaling }\n",
    );
    const out = applyChangeSet(text, curriculum);
    expect(out.diagnostics).toEqual([]);
    expect(ids(applied(out.text), "compute").at(-1)).toBe("autoscaling");
  });

  it("add followed by requires on the added node", async () => {
    const out = await apply(
      "    - type: add\n      track: compute\n      node: { id: autoscaling, title: Autoscaling }\n    - type: requires\n      id: autoscaling\n      requires: [instance-basics]\n",
    );
    expect(out.diagnostics).toEqual([]);
    expect(node(applied(out.text), "autoscaling").requires).toEqual(["instance-basics"]);
  });

  it("rename keeps the old id in formerly, follows requires and returns the rename", async () => {
    const out = await apply(
      "    - type: rename\n      id: vpc-basics\n      newId: vpc-fundamentals\n      title: VPC fundamentals\n",
    );
    expect(out.diagnostics).toEqual([]);
    const result = applied(out.text);
    const renamed = node(result, "vpc-fundamentals");
    expect(renamed.formerly).toEqual(["vpc-intro", "vpc-basics"]);
    expect(renamed.title).toBe("VPC fundamentals");
    expect(node(result, "subnets-and-routing").requires).toEqual(["vpc-fundamentals"]);
    expect(node(result, "instance-basics").requires).toEqual(["vpc-fundamentals"]);
    expect(out.renames).toEqual([{ from: "vpc-basics", to: "vpc-fundamentals" }]);
  });

  it("rename adds formerly to a node that had none, after its aliases", async () => {
    const out = await apply(
      "    - type: rename\n      id: subnets-and-routing\n      newId: subnets\n",
    );
    expect(out.text).toContain(
      "      - id: subnets\n        title: Subnets and route tables\n        summary: Splitting a VPC across Availability Zones and steering traffic.\n        aliases: [subnet, route table]\n        formerly: [subnets-and-routing]\n        requires: [vpc-basics]\n",
    );
  });

  it("collapses a rename chain into one HEAD → final entry", async () => {
    const out = await apply(
      "    - type: rename\n      id: vpc-basics\n      newId: vpc-core\n    - type: rename\n      id: vpc-core\n      newId: vpc-fundamentals\n",
    );
    expect(out.diagnostics).toEqual([]);
    expect(out.renames).toEqual([{ from: "vpc-basics", to: "vpc-fundamentals" }]);
    expect(node(applied(out.text), "vpc-fundamentals").formerly).toEqual([
      "vpc-intro",
      "vpc-basics",
      "vpc-core",
    ]);
  });

  it("retire marks a node retired after its head keys", async () => {
    const out = await apply("    - type: retire\n      id: instance-basics\n");
    expect(node(applied(out.text), "instance-basics").retired).toBe(true);
    expect(out.text).toContain(
      "      - id: instance-basics\n        title: EC2 instances\n        summary: Virtual machines, instance types and where they live in your network.\n        retired: true\n",
    );
  });

  it("retiring a track keeps its nodes as they are", async () => {
    const out = await apply("    - type: retire\n      id: compute\n");
    expect(out.diagnostics).toEqual([]);
    const result = applied(out.text);
    expect(track(result, "compute").retired).toBe(true);
    expect(track(result, "compute").nodes.every((n) => !n.retired)).toBe(true);
    expect(out.text).toContain(
      "  - id: compute\n    title: Compute\n    summary: Running code on virtual machines.\n    retired: true\n    nodes:\n",
    );
  });

  it("retiring an already retired node is a no-op, and the rest of the file is byte-identical", async () => {
    const files = await paperRigFiles("aws-mini");
    const out = await apply("    - type: retire\n      id: nat-gateways\n");
    expect(out.diagnostics).toEqual([]);
    expect(out.text).toBe(`# Topic list, kept by hand.\n${files[CURRICULUM]}`);
    expect(out.text).toContain(
      "      - id: nat-gateways\n        title: NAT gateways\n        retired: true\n      - id",
    );
  });

  it("move takes the node to another track before its boss, or after `after`", async () => {
    const before = await apply(
      "    - type: move\n      id: instance-basics\n      toTrack: networking\n",
    );
    expect(ids(applied(before.text), "networking").slice(-2)).toEqual([
      "instance-basics",
      "networking-boss",
    ]);
    expect(ids(applied(before.text), "compute")).toEqual(["compute-overview", "compute-boss"]);
    const after = await apply(
      "    - type: move\n      id: instance-basics\n      toTrack: networking\n      after: networking-overview\n",
    );
    expect(ids(applied(after.text), "networking")[1]).toBe("instance-basics");
  });

  it("reorder lists active nodes; retired ones stay after them in their order", async () => {
    const out = await apply(
      "    - type: reorder\n      track: networking\n      order: [networking-overview, subnets-and-routing, vpc-basics, networking-boss]\n",
    );
    expect(out.diagnostics).toEqual([]);
    expect(ids(applied(out.text), "networking")).toEqual([
      "networking-overview",
      "subnets-and-routing",
      "vpc-basics",
      "networking-boss",
      "nat-gateways",
    ]);
  });

  it("requires replaces the node's prerequisites, and an empty list removes them", async () => {
    const out = await apply(
      "    - type: requires\n      id: instance-basics\n      requires: [networking-overview, subnets-and-routing]\n    - type: requires\n      id: compute-boss\n      requires: []\n",
    );
    const result = applied(out.text);
    expect(node(result, "instance-basics").requires).toEqual([
      "networking-overview",
      "subnets-and-routing",
    ]);
    expect(node(result, "compute-boss").requires).toEqual([]);
  });

  it("keeps comments and removes pendingChangeSet", async () => {
    const out = await apply("    - type: retire\n      id: instance-basics\n");
    expect(out.text.startsWith("# Topic list, kept by hand.\n")).toBe(true);
    expect(out.text).not.toContain("pendingChangeSet");
    expect(applied(out.text).pendingChangeSet).toBeUndefined();
  });

  it.each<[string, string, string]>([
    [
      "rename of a track",
      "    - type: rename\n      id: compute\n      newId: servers\n",
      "changeSet.rename.track",
    ],
    [
      "rename to a retired id",
      "    - type: rename\n      id: vpc-basics\n      newId: nat-gateways\n",
      "changeSet.rename.taken",
    ],
    [
      "rename to a former id",
      "    - type: rename\n      id: subnets-and-routing\n      newId: vpc-intro\n",
      "changeSet.rename.taken",
    ],
    [
      "rename to a live id",
      "    - type: rename\n      id: subnets-and-routing\n      newId: vpc-basics\n",
      "changeSet.rename.taken",
    ],
    [
      "reorder missing an active node",
      "    - type: reorder\n      track: networking\n      order: [networking-overview, vpc-basics, networking-boss]\n",
      "changeSet.reorder.incomplete",
    ],
    [
      "reorder naming a node of another track",
      "    - type: reorder\n      track: compute\n      order: [compute-overview, instance-basics, vpc-basics, compute-boss]\n",
      "changeSet.reorder.incomplete",
    ],
    [
      "reorder naming a retired node",
      "    - type: reorder\n      track: networking\n      order: [networking-overview, vpc-basics, subnets-and-routing, nat-gateways, networking-boss]\n",
      "changeSet.reorder.incomplete",
    ],
    [
      "reorder listing a node twice",
      "    - type: reorder\n      track: compute\n      order: [compute-overview, instance-basics, instance-basics, compute-boss]\n",
      "changeSet.reorder.incomplete",
    ],
    [
      "move within its own track",
      "    - type: move\n      id: instance-basics\n      toTrack: compute\n",
      "changeSet.move.same-track",
    ],
    ["retire of an unknown id", "    - type: retire\n      id: ghost\n", "changeSet.apply.unknown"],
    [
      "requires on a retired node",
      "    - type: requires\n      id: nat-gateways\n      requires: [vpc-basics]\n",
      "changeSet.apply.retired",
    ],
    [
      "rename of a retired node",
      "    - type: rename\n      id: nat-gateways\n      newId: nat\n",
      "changeSet.apply.retired",
    ],
    [
      "add to a retired track",
      "    - type: retire\n      id: compute\n    - type: add\n      track: compute\n      node: { id: x, title: X }\n",
      "changeSet.apply.retired",
    ],
    [
      "add after a node of another track",
      "    - type: add\n      track: compute\n      after: vpc-basics\n      node: { id: x, title: X }\n",
      "changeSet.apply.unknown",
    ],
    [
      "a change naming an id renamed away earlier",
      "    - type: rename\n      id: vpc-basics\n      newId: vpc-core\n    - type: retire\n      id: vpc-basics\n",
      "changeSet.apply.unknown",
    ],
    [
      "add with a taken id",
      "    - type: add\n      track: compute\n      node: { id: nat-gateways, title: X }\n",
      "changeSet.add.taken",
    ],
  ])("%s → %s", async (_name, changes, code) => {
    const { text, curriculum } = await withSet(changes);
    const out = applyChangeSet(text, curriculum);
    expect(out.diagnostics.map((d) => d.code)).toContain(code);
    expect(out.text).toBe(text);
    expect(out.renames).toEqual([]);
    const problem = out.diagnostics.find((d) => d.code === code);
    expect(problem?.file).toBe(CURRICULUM);
    expect(problem?.field).toMatch(/^pendingChangeSet\.changes\[\d+\]$/);
    expect(problem?.line).toBeGreaterThan(0);
  });

  it("the applied result passes validateRig against the unapplied rig, for every change type", async () => {
    const { files, text, curriculum } = await withSet(
      [
        "    - type: add\n      track: networking\n      node: { id: peering, title: Peering, summary: Linking networks., requires: [vpc-basics] }\n",
        "    - type: rename\n      id: subnets-and-routing\n      newId: subnets\n",
        "    - type: move\n      id: instance-basics\n      toTrack: networking\n      after: subnets\n",
        "    - type: requires\n      id: compute-boss\n      requires: [compute-overview]\n",
        "    - type: reorder\n      track: networking\n      order: [networking-overview, vpc-basics, subnets, instance-basics, peering, networking-boss]\n",
        "    - type: retire\n      id: peering\n",
      ].join(""),
    );
    const previous = (await check(files)).result.rig;
    expect(previous).toBeDefined();
    const out = applyChangeSet(text, curriculum);
    expect(out.diagnostics).toEqual([]);
    const next: RigFiles = { [CURRICULUM]: out.text };
    for (const [path, content] of Object.entries(files)) {
      if (path === CURRICULUM) {
        continue;
      }
      let moved = path;
      for (const rename of out.renames) {
        moved = moved.replace(`nodes/${rename.from}/`, `nodes/${rename.to}/`);
      }
      next[moved] = content;
    }
    const { result } = await check(next);
    const rig = result.rig;
    expect(rig).toBeDefined();
    if (rig === undefined || previous === undefined) {
      return;
    }
    expect(errorsOf([...result.diagnostics, ...validateRig(rig, { previous })])).toEqual([]);
  });
});
