import { describe, expect, it } from "vitest";
import { type Change, changeSchema, curriculumOutline, describeChange } from "../../src/index.js";
import { check, paperRigFiles } from "../helpers/rig-files.js";

describe("curriculumOutline", () => {
  it("prints tracks, nodes, roles, summaries, prerequisites and retired marks", async () => {
    const { result } = await check(await paperRigFiles("aws-mini"));
    const curriculum = result.rig?.curriculum;
    expect(curriculum).toBeDefined();
    if (curriculum === undefined) {
      return;
    }
    expect(curriculumOutline(curriculum)).toMatchInlineSnapshot(`
      "Networking (networking)
        Private networks, subnets and how traffic finds its way.
        - Networking at a glance (networking-overview) [overview]
            The pieces of an AWS network and how they fit together.
        - Virtual private clouds (vpc-basics)
            Your own isolated network inside a region.
            requires: networking-overview
        - Subnets and route tables (subnets-and-routing)
            Splitting a VPC across Availability Zones and steering traffic.
            requires: vpc-basics
        - NAT gateways (nat-gateways) [retired]
        - Networking review (networking-boss) [boss]
            requires: subnets-and-routing
      Compute (compute)
        Running code on virtual machines.
        - Compute at a glance (compute-overview) [overview]
        - EC2 instances (instance-basics)
            Virtual machines, instance types and where they live in your network.
            requires: vpc-basics
        - Compute review (compute-boss) [boss]
            requires: instance-basics"
    `);
  });

  it("marks a retired track", () => {
    const text = curriculumOutline({
      status: "approved",
      tracks: [
        {
          id: "t",
          title: "T",
          retired: true,
          nodes: [
            {
              id: "n",
              title: "N",
              role: "concept",
              tags: [],
              aliases: [],
              requires: [],
              formerly: [],
              retired: false,
            },
          ],
        },
      ],
    });
    expect(text).toBe("T (t) [retired]\n  - N (n)");
  });
});

describe("describeChange", () => {
  const cases: [unknown, string][] = [
    [
      { type: "add", track: "t", node: { id: "a", title: "Alpha" }, after: "b" },
      '+ add "Alpha" (a) to t after b',
    ],
    [{ type: "add", track: "t", node: { id: "a", title: "Alpha" } }, '+ add "Alpha" (a) to t'],
    [{ type: "rename", id: "a", newId: "b" }, "~ rename a → b"],
    [{ type: "rename", id: "a", newId: "b", title: "Beta" }, '~ rename a → b ("Beta")'],
    [{ type: "retire", id: "a" }, "- retire a"],
    [{ type: "move", id: "a", toTrack: "u" }, "↷ move a to u"],
    [{ type: "move", id: "a", toTrack: "u", after: "c" }, "↷ move a to u after c"],
    [{ type: "reorder", track: "t", order: ["a", "b", "c"] }, "⇅ reorder t: a, b, c"],
    [{ type: "requires", id: "a", requires: ["b", "c"] }, "→ a requires b, c"],
    [{ type: "requires", id: "a", requires: [] }, "→ a requires nothing"],
    [
      {
        type: "add-track",
        track: {
          id: "security",
          title: "Security",
          nodes: ["a", "b", "c"].map((id) => ({ id, title: id })),
        },
        afterTrack: "networking",
      },
      '+ add chapter "Security" (security) with 3 topics after networking',
    ],
    [
      { type: "add-track", track: { id: "t", title: "T", nodes: [{ id: "a", title: "A" }] } },
      '+ add chapter "T" (t) with 1 topic',
    ],
    [
      {
        type: "add-phase",
        phase: { id: "l1-t", title: "Practice: T", op: "author", args: { level: "L1" } },
      },
      '+ add part "Practice: T" (l1-t)',
    ],
  ];
  it.each(cases)("%j → %s", (input, expected) => {
    const change: Change = changeSchema.parse(input);
    expect(describeChange(change)).toBe(expected);
  });
});
