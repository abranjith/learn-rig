import { describe, expect, it } from "vitest";
import { openWebNames, openWebRun, type Rig } from "../../src/index.js";
import { check, edit, paperRigFiles } from "../helpers/rig-files.js";

async function aws(status = "approved"): Promise<Rig> {
  const files = await paperRigFiles("aws-mini");
  const { result } = await check(
    status === "approved"
      ? files
      : edit(files, "curriculum.yaml", "status: approved", `status: ${status}`),
  );
  if (result.rig === undefined) throw new Error("the rig does not load");
  return result.rig;
}
const topics = (run: ReturnType<typeof openWebRun>) =>
  run === null
    ? null
    : openWebNames(run.rig, run.scope).flatMap(({ kind, id }) => (kind === "topic" ? [id] : []));

describe("openWebRun", () => {
  it("covers the whole outline for a note, also with deeper chapters", async () => {
    const rig = await aws();
    const outline = { rig, scope: { for: "outline" } };
    expect(openWebRun(rig, { op: "revise", args: { note: "More" } })).toEqual(outline);
    const args = { note: "More", deepen: { tracks: ["compute"] } };
    expect(openWebRun(rig, { op: "revise", args })).toEqual(outline);
  });

  it("covers the topics that go deeper, for chapters alone", async () => {
    const args = { deepen: { tracks: ["compute"] } };
    const run = openWebRun(await aws(), { op: "revise", args });
    expect(run?.scope).toEqual({ for: "sources", pending: true });
    expect(topics(run)).toEqual(["instance-basics"]);
  });

  it("covers the chapters of a search, also on a plan that isn't approved", async () => {
    const args = { tracks: ["compute"] };
    for (const rig of [await aws(), await aws("proposed")]) {
      const run = openWebRun(rig, { op: "research", args });
      expect(topics(run)).toContain("instance-basics");
      expect(topics(run)).not.toContain("vpc-basics");
    }
  });

  it("is null without the open web, before approval, and for a depth it can't plan", async () => {
    const rig = await aws();
    const covered = { deepen: { tracks: ["networking"], to: "L1" } };
    expect(openWebRun(rig, { op: "revise", args: { note: "x", noResearch: true } })).toBeNull();
    expect(openWebRun(await aws("proposed"), { op: "revise", args: { note: "x" } })).toBeNull();
    expect(openWebRun(rig, { op: "revise", args: covered })).toBeNull();
    expect(openWebRun(rig, { op: "approve", args: {} })).toBeNull();
  });
});
