import { describe, expect, it } from "vitest";
import {
  approvedSitesFor,
  blockedSites,
  isResearched,
  newArgsSchema,
  siteAllowed,
  siteFromInput,
  topicsWithoutSource,
  waitingSites,
} from "../../src/index.js";
import { course, webRecord } from "../helpers/course.js";
import {
  check,
  edit,
  errorsOf,
  paperRigFiles,
  withCode,
  withoutResearch,
} from "../helpers/rig-files.js";

describe("siteFromInput", () => {
  it.each([
    ["example.org", "example.org"],
    ["WWW.Example.ORG", "www.example.org"],
    ["example.org.", "example.org"],
    ["  lab.example.org ", "lab.example.org"],
    ["https://Lab.example.org/a/b?c=d#e", "lab.example.org"],
    ["https://lab.example.org.:8443/", "lab.example.org"],
  ])("%j is %s", (text, site) => {
    expect(siteFromInput(text)).toEqual({ site });
  });

  it.each([
    "",
    "localhost",
    "192.0.2.1",
    "https://192.0.2.1/",
    "https://[::1]/",
    "example.org:443",
    "example.org/path",
    "user@example.org",
    "*.example.org",
    "example..org",
    "example.org..",
    "a.xn--p1ai",
    "http://example.org/",
    "ftp://example.org/",
    "https://",
  ])("%j is refused", (text) => {
    expect(siteFromInput(text)).toHaveProperty("problem");
  });
});

describe("siteAllowed", () => {
  const HOSTS = ["example.org", "www.example.org", "lab.example.org"];
  it.each<[string, string[], string[], boolean[]]>([
    ["approve the parent", ["example.org"], [], [true, true, true]],
    ["approve www", ["www.example.org"], [], [false, true, false]],
    ["approve lab", ["lab.example.org"], [], [false, false, true]],
    ["block the parent", HOSTS, ["example.org"], [false, false, false]],
    ["block www", ["example.org"], ["www.example.org"], [true, false, true]],
    ["block lab", ["example.org"], ["lab.example.org"], [true, true, false]],
    [
      "block the parent of an approved host",
      ["lab.example.org"],
      ["example.org"],
      [false, false, false],
    ],
  ])("%s", (_name, domains, blocked, expected) => {
    expect(HOSTS.map((host) => siteAllowed(host, { domains, blocked }))).toEqual(expected);
  });

  it("a name that only ends the same is another site; case and a trailing dot don't matter", () => {
    const entry = { domains: ["example.org"], blocked: [] };
    expect(siteAllowed("badexample.org", entry)).toBe(false);
    expect(siteAllowed("WWW.example.org.", entry)).toBe(true);
    expect(siteAllowed("www.example.org.", { ...entry, blocked: ["www.example.org"] })).toBe(false);
  });
});

describe("blocked sites in the gates", () => {
  const SOURCES = "nodes/vpc-basics/sources.yaml";
  const AVOID = "avoid: [forum.example.com]";
  const run = async (site: string) =>
    check(edit(await paperRigFiles("aws-mini"), "research.yaml", AVOID, `avoid: [${site}]`));

  it("reads the list from the research notes, and has none without them", async () => {
    const { result } = await check(await paperRigFiles("aws-mini"));
    expect(blockedSites(result.rig)).toEqual(["forum.example.com"]);
    const without = await check(withoutResearch(await paperRigFiles("aws-mini")));
    expect(blockedSites(without.result.rig)).toEqual([]);
    expect(blockedSites(undefined)).toEqual([]);
  });

  it("a source record on a blocked host below an approved one", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      SOURCES,
      "https://docs.aws.amazon.com/vpc/latest/userguide/how-it-works.html",
      "https://lab.docs.aws.amazon.com/x",
    );
    const { diagnostics } = await check(
      edit(files, "research.yaml", AVOID, "avoid: [lab.docs.aws.amazon.com]"),
    );
    expect(errorsOf(diagnostics)).toEqual([
      expect.objectContaining({
        code: "source.policy.blocked",
        file: SOURCES,
        field: "records[1].via.url",
        line: expect.any(Number),
      }),
    ]);
  });

  it("a planned page on a blocked site, but not one that waits for approval", async () => {
    const waiting = await check(await paperRigFiles("aws-mini"));
    expect(errorsOf(waiting.diagnostics)).toEqual([]);
    const { diagnostics } = await run("example.org");
    expect(errorsOf(diagnostics)).toEqual([
      expect.objectContaining({
        code: "source.policy.blocked",
        file: "nodes/subnets-and-routing/sources.yaml",
        field: "planned[1].via.url",
      }),
    ]);
  });

  it("a starting page on a blocked site", async () => {
    const found = withCode((await run("docs.aws.amazon.com")).diagnostics, "startPage.blocked");
    expect(found).toEqual([expect.objectContaining({ file: "rig.yaml", field: "startPages[0]" })]);
  });

  it("a new course can't start on a page of a site to avoid", () => {
    const parsed = newArgsSchema.safeParse({
      id: "demo",
      topic: "t",
      dir: "/srv/rigs/demo",
      research: true,
      sources: { web: { domains: ["example.org"] } },
      startPages: ["https://lab.example.org/a"],
      avoid: ["lab.example.org"],
    });
    expect(parsed.error?.issues[0]?.path).toEqual(["startPages", 0]);
  });
});

describe("the sites approval gives a course", () => {
  it("keeps the order, adds every host in use and leaves blocked ones out", async () => {
    const rig = await course({
      domains: ["zoo.example.com", "example.org", "old.example.net"],
      avoid: ["old.example.net", "lab.example.org"],
      planned: {
        soil: ["https://www.example.org/a", "https://example.org/b"],
        water: ["https://lamp.example.org/a"],
      },
      startPages: ["https://start.example.org/a"],
      files: {
        "nodes/seeds/sources.yaml": JSON.stringify({
          records: [webRecord("s1", "https://record.example.com/a")],
        }),
      },
    });
    expect(approvedSitesFor(rig)).toEqual({
      sites: [
        "zoo.example.com",
        "example.org",
        "lamp.example.org",
        "record.example.com",
        "start.example.org",
        "www.example.org",
      ],
      added: ["lamp.example.org", "record.example.com", "start.example.org", "www.example.org"],
      problems: [],
    });
  });

  it("names a host that can't be approved", async () => {
    const rig = await course({ planned: { soil: ["https://192.0.2.1/a"] } });
    expect(approvedSitesFor(rig)).toMatchObject({ sites: [], problems: ["192.0.2.1"] });
  });

  it("waiting sites come with their topics, and a blocked parent never lets one through", async () => {
    const rig = await course({
      domains: ["example.org"],
      planned: {
        soil: ["https://b.example.com/1", "https://www.example.org/1"],
        water: ["https://b.example.com/2", "https://a.example.com/1"],
      },
    });
    expect(waitingSites(rig)).toEqual([
      { site: "a.example.com", topics: ["water"] },
      { site: "b.example.com", topics: ["soil", "water"] },
    ]);
  });

  it("a course counts as researched with a planned source or with notes, not with blocks", async () => {
    expect(isResearched(await course({ avoid: ["example.org"] }))).toBe(false);
    const planned = await course({ planned: { soil: ["https://example.org/a"] } });
    expect(isResearched(planned)).toBe(true);
    const notes = { "research.yaml": JSON.stringify({ questions: ["Why?"] }) };
    expect(isResearched(await course({ files: notes }))).toBe(true);
    expect(topicsWithoutSource(planned).map(({ node }) => node.id)).toEqual([
      "roots-overview",
      "water",
      "seeds",
      "stems-overview",
      "shoots",
      "leaves",
      "fruit-overview",
      "harvest",
    ]);
  });
});
