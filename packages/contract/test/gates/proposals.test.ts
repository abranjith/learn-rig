import { describe, expect, it } from "vitest";
import { check, paperRigFiles, type RigFiles } from "../helpers/rig-files.js";

const proposal = (id: string, sections = ["Need", "Example", "Why existing kinds fall short"]) =>
  `---\nid: ${id}\ntitle: A proposed kind\ncategory: block\nstatus: proposed\ncreated: 2026-12-11\n---\n\n${sections
    .map((s) => `## ${s}\n\nSome text.\n`)
    .join("\n")}`;

async function run(extra: RigFiles) {
  const files = { ...(await paperRigFiles("aws-mini")), ...extra };
  return (await check(files)).diagnostics;
}

describe("proposals gate", () => {
  it("accepts a valid proposal", async () => {
    expect(await run({ "proposals/timeline.md": proposal("timeline") })).toEqual([]);
  });

  it("reports an id that does not match the file name", async () => {
    const found = await run({ "proposals/timeline.md": proposal("timelines") });
    expect(found).toEqual([
      expect.objectContaining({ code: "proposal.id", file: "proposals/timeline.md", field: "id" }),
    ]);
  });

  it("reports each missing heading", async () => {
    const found = await run({ "proposals/timeline.md": proposal("timeline", ["Need"]) });
    expect(found.map((d) => d.code)).toEqual([
      "proposal.section.missing",
      "proposal.section.missing",
    ]);
    expect(found.map((d) => d.message).join(" ")).toContain("Why existing kinds fall short");
  });

  it("warns about a proposal named after a registered kind", async () => {
    const found = await run({ "proposals/callout.md": proposal("callout") });
    expect(found).toEqual([
      expect.objectContaining({ code: "proposal.already-registered", severity: "warning" }),
    ]);
  });

  it("does not warn once the proposal is accepted", async () => {
    const accepted = proposal("callout").replace("status: proposed", "status: accepted");
    expect(await run({ "proposals/callout.md": accepted })).toEqual([]);
  });

  it("reports invalid front matter", async () => {
    const found = await run({
      "proposals/timeline.md": proposal("timeline").replace("category: block", "category: widget"),
    });
    expect(found).toEqual([
      expect.objectContaining({ code: "proposal.meta.invalid", field: "category" }),
    ]);
  });
});
