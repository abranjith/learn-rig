import { describe, expect, it } from "vitest";
import { hostAllowed } from "../../src/index.js";
import { check, edit, paperRigFiles, withCode } from "../helpers/rig-files.js";

describe("hostAllowed", () => {
  const domains = ["docs.example.com"];

  it.each([
    ["docs.example.com", true],
    ["DOCS.example.com", true],
    ["docs.example.com.", true],
    ["eu.docs.example.com", true],
    ["docs.example.com.evil.net", false],
    ["evildocs.example.com", false],
    ["example.com", false],
    ["", false],
  ])("%j → %s", (host, allowed) => {
    expect(hostAllowed(host, domains)).toBe(allowed);
  });
});

describe("source-policy gate", () => {
  const FILE = "nodes/vpc-basics/sources.yaml";
  const URL = "https://docs.aws.amazon.com/vpc/latest/userguide/how-it-works.html";

  async function run(from: string, to: string, path = FILE) {
    return (await check(edit(await paperRigFiles("aws-mini"), path, from, to))).diagnostics;
  }

  it("accepts a subdomain of a policy domain", async () => {
    expect(await run(URL, "https://eu.docs.aws.amazon.com/x")).toEqual([]);
  });

  it.each([
    ["a domain outside policy", "https://example.org/x"],
    ["a look-alike domain", "https://docs.aws.amazon.com.evil.net/x"],
  ])("rejects %s", async (_name, url) => {
    const found = withCode(await run(URL, url), "source.policy.domain");
    expect(found).toEqual([expect.objectContaining({ file: FILE, field: "records[1].via.url" })]);
  });

  it("rejects an unlisted MCP source", async () => {
    const found = withCode(
      await run("sourcePolicy:\n  mcp: [aws-docs]", "sourcePolicy:\n  mcp: []", "rig.yaml"),
      "source.policy.id",
    );
    expect(found.length).toBe(2);
    expect(found.map((d) => d.field)).toContain("records[3].via.source");
  });

  it("rejects an unlisted local source", async () => {
    const found = withCode(
      await run(
        `    via:\n      type: web\n      tool: WebFetch\n      url: ${URL}`,
        "    via:\n      type: local\n      source: notes\n      path: week-1.md",
      ),
      "source.policy.id",
    );
    expect(found).toEqual([
      expect.objectContaining({ file: FILE, field: "records[1].via.source" }),
    ]);
  });
});
