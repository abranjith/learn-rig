import { describe, expect, it } from "vitest";
import {
  isCounted,
  isSearchPage,
  isThin,
  lessonTopics,
  type PlannedSource,
  plannedSourceSchema,
  plannedUrlProblem,
  type Rig,
  rangeExcludesBefore,
  researchFileSchema,
  shortTopics,
  siteRequestSchema,
} from "../../src/index.js";
import {
  check,
  edit,
  paperRigFiles,
  type RigFiles,
  withCode,
  withoutResearch,
} from "../helpers/rig-files.js";

const VPC = "nodes/vpc-basics/sources.yaml";
const SUBNETS = "nodes/subnets-and-routing/sources.yaml";
const aws = () => paperRigFiles("aws-mini");
const load = async (files: RigFiles): Promise<Rig> => {
  const { rig } = (await check(files)).result;
  if (rig === undefined) throw new Error("the rig did not load");
  return rig;
};

const page = (extra: Partial<PlannedSource> = {}): PlannedSource => ({
  id: "guide",
  via: { type: "web", tool: "web", url: "https://www.example.org/guide" },
  title: "A guide",
  mediaType: "text/html",
  why: "It shows each step.",
  openedAt: "2026-12-23T10:15:00Z",
  chars: 6840,
  ...extra,
});

describe("aws-mini's planned sources", () => {
  it("load with their place in the file, and raise no diagnostic outside the policy", async () => {
    const { result, diagnostics } = await check(await aws());
    expect(diagnostics).toEqual([]);
    const vpc = result.rig?.content.get("vpc-basics");
    expect(vpc?.planned.map(({ id, index, bridge }) => [id, index, bridge])).toEqual([
      ["vpc-overview", 0, undefined],
      ["route-tables", 1, undefined],
      ["azure-virtual-networks", 2, "azure"],
    ]);
    const subnets = result.rig?.content.get("subnets-and-routing");
    // www.example.org is not one of the policy's domains: its site waits for approval.
    expect(subnets?.planned[1]?.via).toMatchObject({
      url: "https://www.example.org/notes/subnets",
    });
    expect(subnets?.requests).toMatchObject([{ site: "aws.amazon.com", depth: "L1", index: 0 }]);
    expect(result.rig?.research).toMatchObject({ avoid: ["forum.example.com"] });
    expect(result.rig?.content.get("compute-overview")).toMatchObject({
      planned: [],
      requests: [],
    });
  });

  it("are not records: their ids can't be cited", async () => {
    const files = edit(
      await aws(),
      "nodes/vpc-basics/L0.md",
      '{#b2 cite="s2"}',
      '{#b2 cite="vpc-overview"}',
    );
    expect(withCode((await check(files)).diagnostics, "citation.unknown")).toHaveLength(1);
  });
});

describe("the planned gate", () => {
  const URL_LINE = "url: https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html";
  const local = (path: string, source = "aws-docs") =>
    `via:\n      type: local\n      source: ${source}\n      path: ${path}`;
  const WEB =
    /via:\n {6}type: web\n {6}tool: web\n {6}url: https:\/\/www\.example\.org\/notes\/subnets/;

  it.each<[string, (f: RigFiles) => RigFiles, string, string, string, string]>([
    [
      "an id used twice",
      (f) => edit(f, VPC, "id: route-tables", "id: vpc-overview"),
      "planned.id.duplicate",
      "error",
      VPC,
      "planned[1].id",
    ],
    [
      "an http address",
      (f) => edit(f, SUBNETS, URL_LINE, "url: http://docs.aws.amazon.com/x"),
      "planned.url",
      "error",
      SUBNETS,
      "planned[0].via.url",
    ],
    [
      "an address with credentials",
      (f) => edit(f, SUBNETS, URL_LINE, "url: https://me:secret@docs.aws.amazon.com/x"),
      "planned.url",
      "error",
      SUBNETS,
      "planned[0].via.url",
    ],
    [
      "a search-results page",
      (f) => edit(f, SUBNETS, URL_LINE, "url: https://www.example.org/search?q=subnets"),
      "planned.url",
      "error",
      SUBNETS,
      "planned[0].via.url",
    ],
    [
      "a path outside the folder",
      (f) => edit(f, SUBNETS, WEB, local("../secret.md")),
      "planned.path",
      "error",
      SUBNETS,
      "planned[1].via.path",
    ],
    [
      "a source that isn't in the policy",
      (f) => edit(f, SUBNETS, WEB, local("a.md", "my-notes")),
      "planned.policy.id",
      "error",
      SUBNETS,
      "planned[1].via.source",
    ],
    [
      "an undeclared comparison",
      (f) => edit(f, VPC, "bridge: azure", "bridge: gcp"),
      "planned.bridge",
      "error",
      VPC,
      "planned[2].bridge",
    ],
    [
      "the same page twice",
      (f) =>
        edit(
          f,
          SUBNETS,
          "url: https://www.example.org/notes/subnets",
          "url: https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html#sizes",
        ),
      "planned.duplicate",
      "warning",
      SUBNETS,
      "planned[1].via",
    ],
    [
      "the same request twice",
      (f) => ({
        ...f,
        [SUBNETS]: `${f[SUBNETS]}  - site: aws.amazon.com\n    reason: Asked again.\n    depth: L1\n`,
      }),
      "request.duplicate",
      "warning",
      SUBNETS,
      "requests[1]",
    ],
  ])("%s", async (_name, mutate, code, severity, file, field) => {
    const { diagnostics } = await check(mutate(await aws()));
    const found = withCode(diagnostics, code);
    expect(found).toEqual([expect.objectContaining({ severity, file, field })]);
    expect(found[0]?.line).toBeGreaterThan(1);
  });

  it("an unknown MCP source is not in the policy either", async () => {
    const files = edit(await aws(), VPC, /(planned:[\s\S]*?source: )aws-docs/, "$1other-docs");
    expect(withCode((await check(files)).diagnostics, "planned.policy.id")).toHaveLength(1);
  });

  it("a request for the same site at another depth is not a duplicate", async () => {
    const files = await aws();
    const more = `${files[SUBNETS]}  - site: aws.amazon.com\n    reason: Asked again.\n    depth: L0\n`;
    expect((await check({ ...files, [SUBNETS]: more })).diagnostics).toEqual([]);
  });
});

describe("the contract range", () => {
  const range = async (value: string, change: (f: RigFiles) => RigFiles = (f) => f) => {
    const files = edit(change(await aws()), "rig.yaml", "contract: ^1.3.0", `contract: ${value}`);
    return withCode((await check(files)).diagnostics, "manifest.contract.feature");
  };

  it.each(["^1.1.0", "^1.2.0"])("%s names each addition of 1.3", async (value) => {
    const messages = (await range(value)).map((d) => d.message);
    expect(messages).toHaveLength(3);
    for (const name of ["`planned`", "`requests`", "`research.yaml`"]) {
      expect(messages.filter((message) => message.startsWith(name))).toHaveLength(1);
    }
  });

  it("^1.0.0 also names the starting pages", async () => {
    expect(await range("^1.0.0")).toHaveLength(4);
  });

  it("^1.3.0 is enough, and a course without the additions keeps an older range", async () => {
    expect((await check(await aws())).diagnostics).toEqual([]);
    expect(await range("^1.1.0", withoutResearch)).toEqual([]);
  });

  it.each([
    ["planned: []", "`planned`"],
    ["requests: []", "`requests`"],
  ])("an empty list (%s) counts as used", async (line, name) => {
    const file = "nodes/compute-overview/sources.yaml";
    const found = await range("^1.2.0", (f) => {
      const files = withoutResearch(f);
      return { ...files, [file]: `${files[file]}${line}\n` };
    });
    expect(found.map((d) => d.message.startsWith(name))).toEqual([true]);
  });

  it("rangeExcludesBefore reads ranges, not text", () => {
    expect(rangeExcludesBefore(">=1.3.0 <2.0.0", "1.3.0")).toBe(true);
    expect(rangeExcludesBefore("^1.4.0", "1.3.0")).toBe(true);
    expect(rangeExcludesBefore("1.x", "1.3.0")).toBe(false);
    expect(rangeExcludesBefore("not a range", "1.3.0")).toBe(false);
  });
});

describe("loading a file with bad entries", () => {
  it("one bad planned source leaves the others and the records loaded", async () => {
    const files = edit(await aws(), VPC, "chars: 9120", "chars: many");
    const { result, diagnostics } = await check(files);
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: "schema.invalid", file: VPC, field: "planned[1].chars" }),
    ]);
    const content = result.rig?.content.get("vpc-basics");
    expect(content?.planned.map(({ id, index }) => [id, index])).toEqual([
      ["vpc-overview", 0],
      ["azure-virtual-networks", 2],
    ]);
    expect(content?.sources).toHaveLength(5);
  });

  it("a bad request leaves the planned sources loaded", async () => {
    const files = edit(await aws(), SUBNETS, "- site: aws.amazon.com", "- site: https://x.example");
    const { result, diagnostics } = await check(files);
    expect(diagnostics.every((d) => d.field.startsWith("requests[0]"))).toBe(true);
    expect(diagnostics).not.toEqual([]);
    expect(result.rig?.content.get("subnets-and-routing")).toMatchObject({ requests: [] });
    expect(result.rig?.content.get("subnets-and-routing")?.planned).toHaveLength(2);
  });

  it("more than 12 planned sources is one error; the first 12 and the records load", async () => {
    const files = withoutResearch(await aws());
    const entry = (n: number) =>
      `  - id: p${n}\n    via: { type: web, tool: web, url: "https://www.example.org/${n}" }\n    title: T\n    mediaType: text/html\n    why: W\n    openedAt: 2026-12-23T10:00:00Z\n    chars: 2000\n`;
    const text = `${files[VPC]}planned:\n${Array.from({ length: 13 }, (_, n) => entry(n)).join("")}`;
    const { result, diagnostics } = await check({ ...files, [VPC]: text });
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: "schema.invalid", field: "planned" }),
    ]);
    expect(result.rig?.content.get("vpc-basics")?.planned).toHaveLength(12);
    expect(result.rig?.content.get("vpc-basics")?.sources).toHaveLength(5);
  });

  it("a bad research.yaml is an error and still needs the range", async () => {
    const files = edit(await aws(), "research.yaml", "avoid: [forum.example.com]", "avoid: [x/y]");
    const { result, diagnostics } = await check(files);
    expect(diagnostics).toEqual([
      expect.objectContaining({ file: "research.yaml", field: "avoid[0]" }),
    ]);
    expect(result.rig?.research).toBeUndefined();
    expect(result.rig?.researchFields.has("research")).toBe(true);
  });
});

describe("the schemas", () => {
  it.each<[string, object]>([
    ["a title over 200 characters", { title: "x".repeat(201) }],
    ["a reason over 300 characters", { why: "x".repeat(301) }],
    ["a date that isn't one", { published: "May 2024" }],
    ["a day that doesn't exist", { published: "2024-02-30" }],
    ["an unknown key", { summary: "text" }],
    ["a negative length", { chars: -1 }],
  ])("a planned source refuses %s", (_name, extra) => {
    expect(plannedSourceSchema.safeParse({ ...page(), ...extra }).success).toBe(false);
    expect(plannedSourceSchema.safeParse(page({ published: "2024-05-01" })).success).toBe(true);
  });

  it("a request names a site or a page, never both or neither", () => {
    const rest = { reason: "The figures are only there.", depth: "L1" };
    const ok = (value: object) => siteRequestSchema.safeParse({ ...value, ...rest }).success;
    expect(ok({ site: "data.example.net" })).toBe(true);
    expect(ok({ page: "https://data.example.net/figures" })).toBe(true);
    expect(ok({})).toBe(false);
    expect(ok({ site: "data.example.net", page: "https://data.example.net/figures" })).toBe(false);
    expect(ok({ page: "http://data.example.net/figures" })).toBe(false);
    expect(ok({ site: "https://data.example.net" })).toBe(false);
  });

  it("research notes default to empty lists and refuse unknown keys and long lists", () => {
    expect(researchFileSchema.parse({})).toEqual({
      leftOut: [],
      references: [],
      avoid: [],
      questions: [],
    });
    expect(researchFileSchema.safeParse({ sites: [] }).success).toBe(false);
    const questions = Array.from({ length: 21 }, () => "Which?");
    expect(researchFileSchema.safeParse({ questions }).success).toBe(false);
  });

  it("plannedUrlProblem and isSearchPage", () => {
    expect(plannedUrlProblem("https://www.example.org/a?page=2")).toBeUndefined();
    expect(plannedUrlProblem("nope")).toBeDefined();
    const search = (url: string) => isSearchPage(new URL(url));
    expect(search("https://find.example/?q=tea")).toBe(true);
    expect(search("https://www.example.org/en/search.html?query=tea")).toBe(true);
    // An article about searching, and a page that happens to take a parameter.
    expect(search("https://www.example.org/algorithms/search")).toBe(false);
    expect(search("https://www.example.org/guide?s=2")).toBe(false);
  });
});

describe("counting", () => {
  it("a web page is thin below 1,500 characters", () => {
    expect(isThin(page({ chars: 1499 }))).toBe(true);
    expect(isThin(page({ chars: 1500 }))).toBe(false);
    expect(isCounted(page({ chars: 1499 }))).toBe(false);
  });

  it("a short note counts; a page for the familiar side doesn't", () => {
    const via = { type: "local", source: "notes", path: "a.md" } as const;
    expect(isCounted(page({ via, chars: 90 }))).toBe(true);
    expect(isCounted(page({ bridge: "azure" }))).toBe(false);
  });

  it("shortTopics leaves out challenges, removed topics and removed chapters", async () => {
    const rig = await load(await aws());
    // vpc-basics has two counted sources; subnets-and-routing has one and a thin page.
    expect(shortTopics(rig)).toEqual([
      "networking-overview",
      "subnets-and-routing",
      "compute-overview",
      "instance-basics",
    ]);
    const retired = await load(
      edit(
        await aws(),
        "curriculum.yaml",
        "title: Compute\n",
        "title: Compute\n    retired: true\n",
      ),
    );
    expect(shortTopics(retired)).toEqual(["networking-overview", "subnets-and-routing"]);
    expect(lessonTopics(retired.curriculum).map(({ node }) => node.id)).not.toContain(
      "nat-gateways",
    );
    expect(lessonTopics(undefined)).toEqual([]);
  });
});
