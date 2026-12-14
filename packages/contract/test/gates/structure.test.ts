import { describe, expect, it } from "vitest";
import { flattenAliases, nodeAliases } from "../../src/index.js";
import {
  check,
  edit,
  errorsOf,
  paperRigFiles,
  type RigFiles,
  withCode,
} from "../helpers/rig-files.js";

const CURRICULUM = "curriculum.yaml";

async function curriculumWith(from: string | RegExp, to: string): Promise<RigFiles> {
  return edit(await paperRigFiles("aws-mini"), CURRICULUM, from, to);
}

describe("curriculum schema", () => {
  it("parses aws-mini with defaults", async () => {
    const { result } = await check(await paperRigFiles("aws-mini"));
    const nodes = result.rig?.curriculum?.tracks[0]?.nodes ?? [];
    expect(nodes.map((n) => n.role)).toEqual(["overview", "concept", "concept", "concept", "boss"]);
    expect(nodes[3]?.retired).toBe(true);
    expect(nodes[0]?.requires).toEqual([]);
  });

  it.each([
    [
      "an unknown role",
      "role: overview\n        summary: The pieces",
      "role: intro\n        summary: The pieces",
      "tracks[0].nodes[0].role",
    ],
    ["a bad status", "status: approved", "status: done", "status"],
    [
      "an empty track",
      /nodes:\n {6}- id: compute-overview[\s\S]*$/,
      "nodes: []\n",
      "tracks[1].nodes",
    ],
  ])("rejects %s", async (_name, from, to, field) => {
    const { diagnostics } = await check(await curriculumWith(from, to));
    expect(errorsOf(diagnostics)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ file: CURRICULUM, field, code: "schema.invalid" }),
      ]),
    );
  });
});

describe("structure gate", () => {
  it("passes aws-mini", async () => {
    const { diagnostics } = await check(await paperRigFiles("aws-mini"));
    expect(diagnostics).toEqual([]);
  });

  it.each([
    [
      "a node id used in two tracks",
      "      - id: instance-basics\n",
      "      - id: vpc-basics\n",
      "id.duplicate",
      "tracks[1].nodes[1].id",
    ],
    [
      "a retired id reused by a new node",
      "      - id: instance-basics\n",
      "      - id: nat-gateways\n",
      "id.duplicate",
      "tracks[1].nodes[1].id",
    ],
    [
      "a duplicate track id",
      "  - id: compute\n",
      "  - id: networking\n",
      "id.duplicate",
      "tracks[1].id",
    ],
    [
      "a track without a boss",
      "        title: Compute review\n        role: boss\n",
      "        title: Compute review\n",
      "track.boss.count",
      "tracks[1]",
    ],
    [
      "a track with two overviews",
      "        title: EC2 instances\n",
      "        title: EC2 instances\n        role: overview\n",
      "track.overview.count",
      "tracks[1]",
    ],
    [
      "an unknown prerequisite",
      "requires: [instance-basics]",
      "requires: [nope]",
      "node.requires.unknown",
      "tracks[1].nodes[2].requires[0]",
    ],
    [
      "a node requiring itself",
      "requires: [instance-basics]",
      "requires: [compute-boss]",
      "node.requires.self",
      "tracks[1].nodes[2].requires[0]",
    ],
    [
      "an alias that is still a node id",
      "formerly: [vpc-intro]",
      "formerly: [subnets-and-routing]",
      "id.alias.conflict",
      "tracks[0].nodes[1].formerly[0]",
    ],
  ])("reports %s", async (_name, from, to, code, field) => {
    const { diagnostics } = await check(await curriculumWith(from, to));
    expect(withCode(diagnostics, code)).toEqual(
      expect.arrayContaining([expect.objectContaining({ file: CURRICULUM, field })]),
    );
    expect(withCode(diagnostics, code)[0]?.line).toBeGreaterThan(0);
  });

  it("does not count retired nodes toward the one-boss rule", async () => {
    const files = await curriculumWith(
      "      - id: nat-gateways\n        title: NAT gateways\n",
      "      - id: nat-gateways\n        title: NAT gateways\n        role: boss\n",
    );
    expect(withCode((await check(files)).diagnostics, "track.boss.count")).toEqual([]);
  });

  it("ignores retired tracks for the overview and boss rules", async () => {
    const files = await curriculumWith(
      "        title: Compute review\n        role: boss\n",
      "        title: Compute review\n",
    );
    const retired = edit(
      files,
      CURRICULUM,
      "    title: Compute\n",
      "    title: Compute\n    retired: true\n",
    );
    expect(withCode((await check(retired)).diagnostics, "track.boss.count")).toEqual([]);
  });

  it("warns about a retired prerequisite", async () => {
    const files = await curriculumWith("requires: [instance-basics]", "requires: [nat-gateways]");
    expect(withCode((await check(files)).diagnostics, "node.requires.retired")).toEqual([
      expect.objectContaining({ severity: "warning" }),
    ]);
  });

  it("reports a prerequisite cycle once, naming it", async () => {
    const files = await curriculumWith(
      "        requires: [networking-overview]\n",
      "        requires: [networking-overview, networking-boss]\n",
    );
    const cycles = withCode((await check(files)).diagnostics, "node.requires.cycle");
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.message).toBe(
      "prerequisites form a cycle: networking-boss → subnets-and-routing → vpc-basics → networking-boss",
    );
  });

  it("reports an alias claimed by two nodes", async () => {
    const files = await curriculumWith(
      "        aliases: [subnet, route table]\n",
      "        aliases: [subnet, route table]\n        formerly: [vpc-intro]\n",
    );
    expect(withCode((await check(files)).diagnostics, "id.alias.conflict")).toHaveLength(1);
  });

  it("reports a node folder that matches no node", async () => {
    const files = await paperRigFiles("aws-mini");
    files["nodes/ghost/L0.md"] = files["nodes/compute-overview/L0.md"] ?? "";
    expect(withCode((await check(files)).diagnostics, "node.folder.orphan")).toEqual([
      expect.objectContaining({ file: "nodes/ghost" }),
    ]);
  });

  it("accepts a folder for a retired node", async () => {
    const files = await paperRigFiles("aws-mini");
    files["nodes/nat-gateways/practice.yaml"] = "items: []\n";
    expect(withCode((await check(files)).diagnostics, "node.folder.orphan")).toEqual([]);
  });

  describe("change sets", () => {
    const changeSet = (changes: string) =>
      `pendingChangeSet:\n  note: Split the topic\n  changes:\n${changes}`;

    it("accepts a valid change set on an approved curriculum", async () => {
      const files = await paperRigFiles("aws-mini");
      files[CURRICULUM] = `${files[CURRICULUM]}${changeSet(
        "    - type: add\n      track: compute\n      after: instance-basics\n      node: { id: autoscaling, title: Auto Scaling, requires: [instance-basics] }\n    - type: retire\n      id: compute-overview\n    - type: rename\n      id: vpc-basics\n      newId: vpcs\n    - type: move\n      id: instance-basics\n      toTrack: networking\n    - type: reorder\n      track: networking\n      order: [vpc-basics, networking-overview]\n    - type: requires\n      id: compute-boss\n      requires: [vpc-basics]\n",
      )}`;
      const { diagnostics, result } = await check(files);
      expect(diagnostics).toEqual([]);
      expect(result.rig?.curriculum?.pendingChangeSet?.changes).toHaveLength(6);
    });

    it("rejects a change set on a proposed curriculum", async () => {
      const files = await curriculumWith("status: approved", "status: proposed");
      files[CURRICULUM] =
        `${files[CURRICULUM]}${changeSet("    - type: retire\n      id: compute-overview\n")}`;
      expect(withCode((await check(files)).diagnostics, "changeSet.not-approved")).toHaveLength(1);
    });

    it("reports references to unknown ids", async () => {
      const files = await paperRigFiles("aws-mini");
      files[CURRICULUM] =
        `${files[CURRICULUM]}${changeSet("    - type: rename\n      id: nope\n      newId: yes-please\n")}`;
      expect(withCode((await check(files)).diagnostics, "changeSet.ref.unknown")).toEqual([
        expect.objectContaining({ field: "pendingChangeSet.changes[0].id" }),
      ]);
    });

    it("accepts a reference to a node added or renamed earlier in the set", async () => {
      const files = await paperRigFiles("aws-mini");
      files[CURRICULUM] = `${files[CURRICULUM]}${changeSet(
        "    - type: add\n      track: compute\n      node: { id: autoscaling, title: Auto Scaling }\n    - type: rename\n      id: vpc-basics\n      newId: vpcs\n    - type: requires\n      id: compute-boss\n      requires: [autoscaling, vpcs]\n",
      )}`;
      expect(withCode((await check(files)).diagnostics, "changeSet.ref.unknown")).toEqual([]);
    });

    it("rejects a reference to a node added later in the set", async () => {
      const files = await paperRigFiles("aws-mini");
      files[CURRICULUM] = `${files[CURRICULUM]}${changeSet(
        "    - type: requires\n      id: compute-boss\n      requires: [autoscaling]\n    - type: add\n      track: compute\n      node: { id: autoscaling, title: Auto Scaling }\n",
      )}`;
      expect(withCode((await check(files)).diagnostics, "changeSet.ref.unknown")).toEqual([
        expect.objectContaining({ field: "pendingChangeSet.changes[0].requires[0]" }),
      ]);
    });

    it("rejects an unknown change type", async () => {
      const files = await paperRigFiles("aws-mini");
      files[CURRICULUM] =
        `${files[CURRICULUM]}${changeSet("    - type: delete\n      id: vpc-basics\n")}`;
      expect(errorsOf((await check(files)).diagnostics)[0]?.field).toMatch(
        /^pendingChangeSet\.changes\[0\]/,
      );
    });
  });
});

describe("aliases", () => {
  it("flattens alias chains", () => {
    const flat = flattenAliases(
      new Map([
        ["a", "b"],
        ["b", "c"],
      ]),
    );
    expect(Object.fromEntries(flat)).toEqual({ a: "c", b: "c" });
  });

  it("stops on a cycle", () => {
    const flat = flattenAliases(
      new Map([
        ["a", "b"],
        ["b", "a"],
      ]),
    );
    expect(flat.size).toBe(2);
  });

  it("collects node aliases from the curriculum", async () => {
    const { result } = await check(await paperRigFiles("aws-mini"));
    expect(Object.fromEntries(nodeAliases(result.rig?.curriculum))).toEqual({
      "vpc-intro": "vpc-basics",
    });
  });
});
