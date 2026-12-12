import { describe, expect, it } from "vitest";
import { check, edit, paperRigFiles, withCode } from "../helpers/rig-files.js";

const VPC_L0 = "nodes/vpc-basics/L0.md";
const BEAT = '::::beat{#b1 cite="s1"}\n';

async function withLink(link: string, anchor = BEAT, where: "after" | "inside" = "after") {
  const replacement =
    where === "after"
      ? `${anchor}See [this](${link}).\n\n`
      : anchor.replace("]{", ` [x](${link})]{`);
  const files = edit(await paperRigFiles("aws-mini"), VPC_L0, anchor, replacement);
  return (await check(files)).diagnostics;
}

describe("links gate", () => {
  it.each([
    ["node:subnets-and-routing"],
    ["node:vpc-basics/L1"],
    ["https://docs.aws.amazon.com/vpc/"],
    ["mailto:team@example.test"],
  ])("accepts %s", async (link) => {
    expect(await withLink(link)).toEqual([]);
  });

  it.each([
    ["node:nope", "link.broken", "error"],
    ["node:nope/L0", "link.broken", "error"],
    ["node:subnets-and-routing/L1", "link.level.missing", "warning"],
    ["node:nat-gateways", "link.retired", "warning"],
    ["node:vpc-intro", "link.alias", "warning"],
    ["./notes.md", "link.local", "error"],
    ["#anchor", "link.local", "error"],
    ["../other-rig/x.md", "link.local", "error"],
    ["file:///etc/passwd", "link.local", "error"],
    ["http://example.test/x", "link.scheme", "error"],
    ["javascript:alert(1)", "link.scheme", "error"],
  ])("reports %s as %s", async (link, code, severity) => {
    const found = withCode(await withLink(link), code);
    expect(found).toEqual([expect.objectContaining({ file: VPC_L0, severity, line: 18 })]);
  });

  it("names the current id for an alias link", async () => {
    const [found] = withCode(await withLink("node:vpc-intro"), "link.alias");
    expect(found?.message).toContain("vpc-basics");
  });

  it("checks links inside a cheat-sheet row", async () => {
    const row = '::row[A logically isolated network in one region.]{#r1 term="VPC" cite="s1"}';
    expect(withCode(await withLink("node:nope", row, "inside"), "link.broken")).toHaveLength(1);
  });

  it("checks links inside a reveal", async () => {
    const reveal = ":::reveal\n";
    expect(withCode(await withLink("node:nope", reveal), "link.broken")).toHaveLength(1);
  });

  it("checks reference-style links", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      VPC_L0,
      BEAT,
      `${BEAT}See [this][ref].\n\n[ref]: node:nope\n\n`,
    );
    expect(withCode((await check(files)).diagnostics, "link.broken")).toHaveLength(1);
  });
});
