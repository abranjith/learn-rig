import { authorArgsSchema } from "@learn-rig/contract";
import { expect, it } from "vitest";
import { planAuthor } from "../../src/author/plan.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";

const fixture = fixtureFiles("aws-mini");

it.each([
  [{ level: "L0" }, []],
  [{ level: "L1", tracks: ["networking"] }, ["subnets-and-routing"]],
  [
    { level: "L1", tracks: ["networking"], regenerate: true },
    ["vpc-basics", "subnets-and-routing"],
  ],
  [{ level: "L1", tracks: ["compute"] }, ["instance-basics"]],
  [{ level: "L1", regenerate: true, limit: 1 }, ["vpc-basics"]],
] as const)("plans tasks in curriculum order for %j", async (input, ids) => {
  const result = planAuthor(await rigFrom(fixture), authorArgsSchema.parse(input));
  expect(result.tasks.map((task) => task.data.node)).toEqual(ids);
  expect(result.skipped.some(({ node }) => node === "nat-gateways")).toBe(false);
});

it("reports why a task was skipped, including missing lower layers", async () => {
  const rig = await rigFrom(fixture, { "nodes/instance-basics/L0.md": null });
  const result = planAuthor(rig, authorArgsSchema.parse({ level: "L1" }));
  expect(result.skipped).toEqual(
    expect.arrayContaining([
      { node: "networking-overview", code: "not_applicable", reason: "no layer at this level" },
      {
        node: "vpc-basics",
        code: "complete",
        reason: "already written; pass --regenerate to rewrite it",
      },
      { node: "instance-basics", code: "needs_lessons", reason: "write L0 first" },
    ]),
  );
});
