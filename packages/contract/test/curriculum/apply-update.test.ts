import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  applyUpdate,
  type PlannedSource,
  type Rig,
  type UpdatedCourse,
  updatedRig,
  validateRig,
} from "../../src/index.js";
import { plannedPage } from "../helpers/course.js";
import { check, edit, paperRigFiles, type RigFiles, withUpdate } from "../helpers/rig-files.js";

const CURRICULUM = "curriculum.yaml";
const MANIFEST = "rig.yaml";
const RESEARCH = "research.yaml";
const aws = () => paperRigFiles("aws-mini");

interface Applied {
  readonly rig: Rig;
  readonly out: UpdatedCourse;
}

async function applied(files: RigFiles): Promise<Applied> {
  const { result } = await check(files);
  const rig = result.rig;
  if (rig?.curriculum === undefined) {
    throw new Error(`did not load: ${JSON.stringify(result.diagnostics)}`);
  }
  const out = applyUpdate({
    rig,
    curriculumText: files[CURRICULUM] ?? "",
    manifestText: files[MANIFEST] ?? "",
    sourcesText: (node) => files[`nodes/${node}/sources.yaml`],
    researchText: files[RESEARCH],
  });
  return { rig, out };
}

/** aws-mini on contract 1.4 with a pending set of these changes. */
async function withSet(
  changes: readonly object[],
  extra: object = {},
  files?: RigFiles,
): Promise<RigFiles> {
  const base = files ?? edit(await aws(), MANIFEST, "contract: ^1.3.0", "contract: ^1.4.0");
  const set = JSON.stringify({ note: "More.", changes, ...extra });
  return { ...base, [CURRICULUM]: `${base[CURRICULUM]}pendingChangeSet: ${set}\n` };
}

const topic = (id: string, extra: object = {}) => ({ id, title: id, ...extra });
const nodesOf = (id: string) => [
  topic(`${id}-overview`, { role: "overview" }),
  topic(`${id}-topic`),
  topic(`${id}-boss`, { role: "boss" }),
];
const chapter = (id: string, extra: object = {}, nodes = nodesOf(id)) => ({
  type: "add-track",
  track: { id, title: id, nodes },
  ...extra,
});
const part = (id: string, args: object = { level: "L1", tracks: ["compute"] }) => ({
  type: "add-phase",
  phase: { id, title: id, op: "author", args },
});
const RETIRE = { type: "retire", id: "instance-basics" };
const page = (url: string, id = "page") => plannedPage(url, id) as PlannedSource;
const AWS_PAGE = "https://docs.aws.amazon.com/ec2/new-page.html";

const outline = (text: string) =>
  Object.fromEntries(
    (parse(text) as { tracks: { id: string; nodes: { id: string }[] }[] }).tracks.map((t) => [
      t.id,
      t.nodes.map(({ id }) => id),
    ]),
  );
const codes = ({ out }: Applied) => out.diagnostics.map(({ code, field }) => [code, field]);

function expectUnchanged({ out }: Applied, files: RigFiles): void {
  expect(out.curriculum).toBe(files[CURRICULUM]);
  expect(out.manifest).toBe(files[MANIFEST]);
  expect([...out.sources]).toEqual([]);
  expect(out.research).toBeUndefined();
  expect(out.renames).toEqual([]);
}

describe("applyUpdate", () => {
  it("returns every text as it is without a pending set", async () => {
    const files = await aws();
    const result = await applied(files);
    expect(result.out.diagnostics).toEqual([]);
    expectUnchanged(result, files);
    expect(updatedRig(result.rig, result.out).content.size).toBe(result.rig.content.size);
  });

  it("applies the whole fixture, and the course after it is valid", async () => {
    const files = withUpdate(await aws());
    const { rig, out } = await applied(files);
    expect(out.diagnostics).toEqual([]);
    expect(Object.keys(outline(out.curriculum))).toEqual(["networking", "security", "compute"]);
    expect(parse(out.curriculum)).not.toHaveProperty("pendingChangeSet");
    const manifest = parse(out.manifest);
    expect(manifest.phases.map(({ id }: { id: string }) => id)).toEqual([
      "l0-all",
      "l1-networking",
      "networking-bosses",
      "l1-compute-security",
      "scenarios-security",
    ]);
    expect(manifest.sourcePolicy.web.domains).toEqual([
      "docs.aws.amazon.com",
      "learn.microsoft.com",
      "owasp.org",
    ]);
    expect([...out.sources.keys()]).toEqual([
      "security-overview",
      "identity-policies",
      "instance-basics",
    ]);
    expect(parse(out.sources.get("security-overview") ?? "")).toMatchObject({
      records: [],
      planned: [{ id: "iam-introduction" }, { id: "security-pillar" }],
    });
    const instance = out.sources.get("instance-basics") ?? "";
    expect(instance.startsWith(files["nodes/instance-basics/sources.yaml"] as string)).toBe(true);
    expect(parse(out.research ?? "").leftOut.map(({ title }: { title: string }) => title)).toEqual([
      "Hybrid connections",
      "Incident response",
    ]);

    const next = updatedRig(rig, out);
    expect(validateRig(next).filter(({ severity }) => severity === "error")).toEqual([]);
    expect(next.content.get("security-overview")?.planned).toHaveLength(2);
    expect(next.files).toContain("nodes/identity-policies/sources.yaml");
    expect(next.research?.leftOut).toHaveLength(2);

    // What is written reads back as the same course.
    const written: RigFiles = {
      ...files,
      [CURRICULUM]: out.curriculum,
      [MANIFEST]: out.manifest,
      [RESEARCH]: out.research ?? "",
      ...Object.fromEntries([...out.sources].map(([id, t]) => [`nodes/${id}/sources.yaml`, t])),
    };
    const again = await check(written);
    expect(again.diagnostics).toEqual([]);
    expect(again.result.rig?.manifest).toEqual(next.manifest);
    expect(again.result.rig?.curriculum).toEqual(next.curriculum);
    expect(again.result.rig?.research).toEqual(next.research);
    for (const [id, content] of again.result.rig?.content ?? []) {
      expect(next.content.get(id)).toEqual(content);
    }
  });

  it("keeps comments in every file", async () => {
    const update = withUpdate(await aws());
    const files: RigFiles = {
      ...update,
      [CURRICULUM]: `# My outline.\n${update[CURRICULUM]}`,
      [MANIFEST]: (update[MANIFEST] ?? "").replace("phases:\n", "phases: # in this order\n"),
      [RESEARCH]: `# My notes.\n${update[RESEARCH]}`,
      "nodes/instance-basics/sources.yaml": `# Read by me.\n${update["nodes/instance-basics/sources.yaml"]}`,
    };
    const { out } = await applied(files);
    expect(out.curriculum).toMatch(/^# My outline\./);
    expect(out.manifest).toContain("# in this order\n");
    expect(out.manifest).toMatch(/^# Paper rig/);
    expect(out.manifest).toContain("args: {level: L1, tracks: [compute, security]}");
    expect(out.research).toMatch(/^# My notes\./);
    expect(out.sources.get("instance-basics")).toMatch(/^# Read by me\./);
  });

  it("places a new chapter after the one it names, or last", async () => {
    const order = async (...changes: object[]) => {
      const { out } = await applied(await withSet(changes));
      expect(out.diagnostics).toEqual([]);
      return Object.keys(outline(out.curriculum));
    };
    expect(await order(chapter("a"))).toEqual(["networking", "compute", "a"]);
    expect(await order(chapter("a", { afterTrack: "networking" }))).toEqual([
      "networking",
      "a",
      "compute",
    ]);
    expect(
      await order(chapter("a", { afterTrack: "networking" }), chapter("b", { afterTrack: "a" })),
    ).toEqual(["networking", "a", "b", "compute"]);
  });

  it("later changes can use the new chapter", async () => {
    const { out } = await applied(
      await withSet([
        chapter("a"),
        { type: "move", id: "instance-basics", toTrack: "a", after: "a-topic" },
        { type: "add", track: "a", node: topic("late", { requires: ["a-topic"] }) },
        { type: "requires", id: "a-boss", requires: ["late"] },
      ]),
    );
    expect(out.diagnostics).toEqual([]);
    expect(outline(out.curriculum).a).toEqual([
      "a-overview",
      "a-topic",
      "instance-basics",
      "late",
      "a-boss",
    ]);
  });

  it("refuses to follow an unknown, later or retired chapter", async () => {
    expect(codes(await applied(await withSet([chapter("a", { afterTrack: "nope" })])))).toEqual([
      ["changeSet.apply.unknown", "pendingChangeSet.changes[0]"],
    ]);
    const later = await withSet([chapter("a", { afterTrack: "b" }), chapter("b")]);
    expect(codes(await applied(later))).toEqual([
      ["changeSet.apply.unknown", "pendingChangeSet.changes[0]"],
    ]);
    const retired = await withSet([
      { type: "retire", id: "compute" },
      chapter("a", { afterTrack: "compute" }),
      part("more"),
    ]);
    expect(codes(await applied(retired))).toEqual([
      ["changeSet.apply.retired", "pendingChangeSet.changes[1]"],
      ["changeSet.apply.retired", "pendingChangeSet.changes[2].phase.args.tracks[0]"],
    ]);
  });

  it.each([
    ["an active topic", "vpc-basics"],
    ["a retired topic", "nat-gateways"],
    ["a former id", "vpc-intro"],
    ["a chapter", "compute"],
  ])("refuses an id that is taken by %s", async (_what, id) => {
    const asChapter = await applied(await withSet([chapter(id)]));
    expect(codes(asChapter)).toContainEqual(["changeSet.add.taken", "pendingChangeSet.changes[0]"]);
    const nodes = [topic("a-overview", { role: "overview" }), topic(id), topic("a-boss")];
    const asTopic = await applied(await withSet([chapter("a", {}, nodes)]));
    expect(codes(asTopic)).toEqual([["changeSet.add.taken", "pendingChangeSet.changes[0]"]]);
  });

  it("refuses an id an earlier change took, and one used twice in the chapter", async () => {
    const twice = await applied(await withSet([chapter("a"), chapter("b", {}, nodesOf("a"))]));
    expect(codes(twice).map(([code]) => code)).toEqual(Array(3).fill("changeSet.add.taken"));
    const inside = await applied(await withSet([chapter("a", {}, [topic("a")])]));
    expect(codes(inside)).toEqual([["changeSet.add.taken", "pendingChangeSet.changes[0]"]]);
  });

  it("refuses a part id that is taken, and a part for an unknown chapter", async () => {
    const files = await withSet([
      part("l0-all"),
      part("more"),
      part("more"),
      part("late", { level: "L1", tracks: ["a"] }),
      chapter("a"),
    ]);
    const result = await applied(files);
    expect(codes(result)).toEqual([
      ["changeSet.phase.taken", "pendingChangeSet.changes[0].phase.id"],
      ["changeSet.phase.taken", "pendingChangeSet.changes[2].phase.id"],
      ["changeSet.apply.unknown", "pendingChangeSet.changes[3].phase.args.tracks[0]"],
    ]);
    expectUnchanged(result, files);
  });

  it("a level the course doesn't have shows when the updated course is checked", async () => {
    const { rig, out } = await applied(
      await withSet([part("deep", { level: "L4", tracks: ["compute"] })]),
    );
    expect(validateRig(updatedRig(rig, out)).map(({ code }) => code)).toContain(
      "phase.level.undeclared",
    );
  });

  it("creates the part list and the web policy when the course has none", async () => {
    const base = edit(await aws(), MANIFEST, "contract: ^1.3.0", "contract: ^1.4.0");
    const manifest = parse(base[MANIFEST] ?? "");
    const { phases: _phases, startPages: _pages, ...rest } = manifest;
    const files = await withSet(
      [part("more")],
      {
        sources: [{ node: "vpc-basics", planned: [page(AWS_PAGE)] }],
        sites: ["docs.aws.amazon.com"],
      },
      { ...base, [MANIFEST]: JSON.stringify({ ...rest, sourcePolicy: { mcp: ["aws-docs"] } }) },
    );
    const { out } = await applied(files);
    expect(out.diagnostics).toEqual([]);
    const after = parse(out.manifest);
    expect(after.phases).toEqual([
      { id: "more", title: "more", op: "author", args: { level: "L1", tracks: ["compute"] } },
    ]);
    expect(after.sourcePolicy.web).toEqual({ domains: ["docs.aws.amazon.com"] });
  });

  it("a renamed topic keeps its records and gets the new sources", async () => {
    const files = await withSet(
      [
        { type: "rename", id: "instance-basics", newId: "machines", title: "Machines" },
        { type: "rename", id: "machines", newId: "servers" },
      ],
      { sources: [{ node: "servers", planned: [page(AWS_PAGE)] }] },
    );
    const { rig, out } = await applied(files);
    expect(out.renames).toEqual([{ from: "instance-basics", to: "servers" }]);
    const text = parse(out.sources.get("servers") ?? "");
    expect(text.records.map(({ id }: { id: string }) => id)).toEqual(["s1", "s2", "s3"]);
    expect(text.planned).toHaveLength(1);
    const next = updatedRig(rig, out);
    expect(next.content.has("instance-basics")).toBe(false);
    expect(next.content.get("servers")?.layers).toHaveLength(1);
    expect(next.content.get("servers")?.planned[0]?.file).toBe("nodes/servers/sources.yaml");
  });

  it("stores a page once, and gives a taken id a number", async () => {
    const old = "https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html";
    const files = await withSet([part("more")], {
      sources: [
        {
          node: "subnets-and-routing",
          planned: [page(old, "x"), page(AWS_PAGE, "subnet-sizing"), page(AWS_PAGE, "again")],
        },
      ],
    });
    const { out } = await applied(files);
    expect(out.diagnostics).toEqual([]);
    const planned = parse(out.sources.get("subnets-and-routing") ?? "").planned;
    expect(planned.map(({ id }: { id: string }) => id)).toEqual([
      "subnet-sizing",
      "subnet-notes",
      "subnet-sizing-2",
    ]);
  });

  it("reports sources of topics that aren't there, are removed or are listed twice", async () => {
    const entry = (node: string) => ({ node, planned: [page(AWS_PAGE)] });
    const files = await withSet([RETIRE], {
      sources: ["nope", "instance-basics", "nat-gateways", "vpc-basics", "vpc-basics"].map(entry),
    });
    const result = await applied(files);
    expect(codes(result)).toEqual([
      ["changeSet.sources.node", "pendingChangeSet.sources[0].node"],
      ["changeSet.sources.node", "pendingChangeSet.sources[1].node"],
      ["changeSet.sources.node", "pendingChangeSet.sources[2].node"],
      ["changeSet.sources.duplicate", "pendingChangeSet.sources[4].node"],
    ]);
    expectUnchanged(result, files);
  });

  it("reports sites that are missing, not needed or avoided", async () => {
    const sites = async (url: string, list: string[]) =>
      codes(
        await applied(
          await withSet([part("more")], {
            sources: [{ node: "vpc-basics", planned: [page(url)] }],
            sites: list,
          }),
        ),
      );
    const at = "pendingChangeSet.sources[0].planned[0].via.url";
    expect(await sites("https://owasp.org/a", [])).toEqual([["changeSet.sites.missing", at]]);
    expect(await sites("https://www.owasp.org/a", ["owasp.org"])).toEqual([]);
    expect(await sites(AWS_PAGE, ["docs.aws.amazon.com"])).toEqual([
      ["changeSet.sites.unused", "pendingChangeSet.sites[0]"],
    ]);
    expect(await sites(AWS_PAGE, ["owasp.org"])).toEqual([
      ["changeSet.sites.unused", "pendingChangeSet.sites[0]"],
    ]);
    expect(await sites("https://owasp.org/a", ["owasp.org", "owasp.org"])).toEqual([
      ["changeSet.sites.unused", "pendingChangeSet.sites[1]"],
    ]);
    expect(await sites("https://forum.example.com/a", ["forum.example.com"])).toEqual([
      ["changeSet.sites.avoided", at],
      ["changeSet.sites.avoided", "pendingChangeSet.sites[0]"],
    ]);
  });

  it("reports a chapter that loses its last topic instead of throwing", async () => {
    const files = await withSet([
      chapter("a", {}, [topic("only")]),
      { type: "move", id: "only", toTrack: "compute" },
    ]);
    const result = await applied(files);
    expect(codes(result)).toEqual([["changeSet.apply.invalid", "pendingChangeSet"]]);
    expectUnchanged(result, files);
    expect(updatedRig(result.rig, result.out)).toBe(result.rig);
  });

  it("creates research.yaml, and leaves out what is noted already", async () => {
    const { [RESEARCH]: _research, ...base } = edit(
      await aws(),
      MANIFEST,
      "contract: ^1.3.0",
      "contract: ^1.4.0",
    );
    const leftOut = [{ title: "Costs", why: "Not asked for." }];
    const { rig, out } = await applied(await withSet([RETIRE], { leftOut }, base));
    expect(parse(out.research ?? "")).toEqual({ leftOut });
    expect(updatedRig(rig, out).files).toContain(RESEARCH);

    const known = [{ title: "Hybrid connections", why: "Again." }];
    expect((await applied(await withSet([RETIRE], { leftOut: known }))).out.research).toBe(
      undefined,
    );
  });

  it("keeps Windows line ends", async () => {
    const update = withUpdate(await aws());
    const files = Object.fromEntries(
      Object.entries(update).map(([path, text]) => [path, text.replace(/\r?\n/g, "\r\n")]),
    );
    const { out } = await applied(files);
    expect(out.manifest.replaceAll("\r\n", "")).not.toContain("\n");
    expect(out.sources.get("instance-basics")?.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("changes nothing but the outline for a set without 1.4 additions", async () => {
    const files = await withSet([RETIRE], {}, await aws());
    const { out } = await applied(files);
    expect(out.diagnostics).toEqual([]);
    expect(out.manifest).toBe(files[MANIFEST]);
    expect(out.sources.size).toBe(0);
    expect(out.research).toBeUndefined();
    expect(out.curriculum).toBe(
      (await aws())[CURRICULUM]?.replace(
        "Virtual machines, instance types and where they live in your network.\n",
        "Virtual machines, instance types and where they live in your network.\n        retired: true\n",
      ),
    );
  });
});
