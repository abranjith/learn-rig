import { expect, it } from "vitest";
import { parse } from "yaml";
import { replaceRequests, siteRequests } from "../../src/author/site-requests.js";
import { silentLogger } from "../../src/job/logger.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";

it("drops invalid, redundant and blocked requests without rejecting the lesson", async () => {
  const mixed = await rigFrom(fixtureFiles("aws-mini"));
  const live: typeof mixed = {
    ...mixed,
    manifest: { ...mixed.manifest, sourcePolicy: { ...mixed.manifest.sourcePolicy, mcp: [] } },
  };
  const read = (text: string, rig = live) =>
    siteRequests(rig, "subnets-and-routing", "L1", text, silentLogger());
  expect(read("{")).toEqual([]);
  const site = { site: "more.example", reason: "more detail" };
  for (const invalid of [
    { site: "localhost" },
    { site: "forum.example.com" },
    { site: "a.docs.aws.amazon.com" },
    { reason: "x".repeat(301) },
    { reason: "a\nb" },
  ])
    expect(read(JSON.stringify([{ ...site, ...invalid }]))).toEqual([]);
  expect(read(JSON.stringify([site, site]))).toEqual([{ ...site, depth: "L1" }]);
  expect(
    read(
      JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ ...site, site: `site${i}.example` }))),
    ),
  ).toHaveLength(5);
  const pages = [
    "https://more.example/",
    "https://user@more.example/",
    "http://more.example/",
    "https://www.example.org/notes/subnets",
  ].map((page) => ({ page, reason: "example" }));
  expect(read(JSON.stringify(pages), mixed)).toEqual([{ ...pages[0], depth: "L1" }]);
  const original = "records: []\nrequests:\n  - {site: old.example, reason: details, depth: L0}\n";
  const updated = replaceRequests(original, ["L1"], [{ ...site, depth: "L1" }]);
  expect(parse(updated ?? "").requests).toHaveLength(2);
  expect(parse(replaceRequests(updated, ["L1"], []) ?? "").requests).toEqual(
    parse(original).requests,
  );
});
