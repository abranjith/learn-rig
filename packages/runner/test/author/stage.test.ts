import { type AuthorArgs, authorArgsSchema } from "@learn-rig/contract";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { planAuthor } from "../../src/author/plan.js";
import { stageAuthor } from "../../src/author/stage.js";
import type { OpContext } from "../../src/ops/types.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";

it.each(["instance-basics", "subnets-and-routing"])("isolates the plan for %s", async (node) => {
  const input = fixtureFiles("aws-mini");
  const head = await rigFrom(input);
  const args = authorArgsSchema.parse({ node, level: "L1" });
  const [task] = planAuthor(head, args).tasks;
  if (!task) throw new Error("missing task");
  const ctx = {
    args,
    head,
    readHead: async (path: string) => input[path],
  } as OpContext<AuthorArgs>;
  const { files } = await stageAuthor(ctx, task);
  const plan = files["context/planned-sources.md"];
  if (node === "instance-basics") expect(plan).toBeUndefined();
  else expect(plan).toContain("subnet-sizing.html");
  const records = files["context/sources.yaml"] ?? "";
  expect(records).not.toContain("subnet-sizing.html");
  expect(Object.keys(parse(records))).toEqual(["records"]);
});
