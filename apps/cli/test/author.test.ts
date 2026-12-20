// @module-tag git
import { createScriptedAdapter } from "@learn-rig/runner";
import { expect, it } from "vitest";
import { gitRig } from "./helpers/git-rig.js";
import { rig } from "./helpers/io.js";

it("validates author arguments, including conflicting scope and invalid limits", async () => {
  const repo = await gitRig();
  const io = { env: repo.env, services: { adapter: createScriptedAdapter({ script: () => [] }) } };
  for (const flags of [
    ["--level", "L0", "--track", "breathing", "--node", "side-breathing"],
    ["--level", "L0", "--limit", "0"],
    ["--level", "L0", "--limit", "1.5"],
    ["--level", "L3"],
    ["--level", "L0", "--node", "missing"],
    ["--level", "L0", "--node", "breathing-boss"],
  ]) {
    expect((await rig(["author", repo.rigDir, ...flags], io)).code).toBe(2);
  }
}, 60_000);
