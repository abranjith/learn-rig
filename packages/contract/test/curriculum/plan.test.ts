import { describe, expect, it } from "vitest";
import {
  coursePlan,
  coursePlanSchema,
  plannedSites,
  type Rig,
  waitingSites,
} from "../../src/index.js";
import {
  check,
  edit,
  paperRigFiles,
  type RigFiles,
  withoutResearch,
} from "../helpers/rig-files.js";

const load = async (files: RigFiles): Promise<Rig> => {
  const { rig } = (await check(files)).result;
  if (rig === undefined) throw new Error("the rig did not load");
  return rig;
};
const page = (id: string, url: string, extra = "") => `  - id: ${id}
    via: { type: web, tool: web, url: "${url}" }
    title: ${id}
    mediaType: text/html
    why: It helps.
    openedAt: 2026-12-23T10:15:00Z
    chars: ${extra === "thin" ? 200 : 6000}
${extra !== "" && extra !== "thin" ? `    bridge: ${extra}\n` : ""}`;

/** aws-mini with only these planned pages, by topic. */
async function withPages(pages: Record<string, string[]>): Promise<Rig> {
  const files = withoutResearch(await paperRigFiles("aws-mini"));
  for (const [topic, list] of Object.entries(pages)) {
    const path = `nodes/${topic}/sources.yaml`;
    files[path] = `${(files[path] ?? "records: []\n").trimEnd()}\nplanned:\n${list.join("")}`;
  }
  return load(files);
}

describe("coursePlan", () => {
  it("describes a researched course", async () => {
    const plan = coursePlan(await load(await paperRigFiles("aws-mini")));
    expect(coursePlanSchema.parse(plan)).toEqual(plan);
    expect(plan).toMatchSnapshot();
  });

  it("describes a course without planned sources", async () => {
    const plan = coursePlan(await load(await paperRigFiles("swimming-mini")));
    expect(coursePlanSchema.parse(plan)).toEqual(plan);
    expect(plan).toMatchObject({ researched: false, attention: [], referencesShort: false });
    expect(plan).toMatchSnapshot();
  });

  it("says which topics need attention, and never a challenge", async () => {
    const rig = await withPages({
      "networking-overview": [page("a", "https://a.example/1")],
      "vpc-basics": [page("a", "https://a.example/1"), page("b", "https://b.example/1")],
      "subnets-and-routing": [page("a", "https://a.example/2", "thin")],
      "compute-overview": [page("a", "https://a.example/3", "azure")],
    });
    expect(
      coursePlan(rig).attention.map(({ topic, reason, thin }) => [topic, reason, thin]),
    ).toEqual([
      ["subnets-and-routing", "no-source", 1],
      ["compute-overview", "no-source", 0],
      ["instance-basics", "no-source", 0],
      ["networking-overview", "one-source", 0],
    ]);
  });

  it("notices an outline with fewer than two references", async () => {
    const files = await paperRigFiles("aws-mini");
    files["research.yaml"] = "questions: [Why?]\n";
    const plan = coursePlan(await load(files));
    expect(plan).toMatchObject({ referencesShort: true, questions: ["Why?"], references: [] });
  });

  it("a course without an outline still has a plan", async () => {
    const { "curriculum.yaml": _gone, ...files } = await paperRigFiles("aws-mini");
    expect(coursePlan(await load(files))).toMatchObject({
      status: "proposed",
      chapters: [],
      size: { chapters: 0, topics: 0, lessons: 0 },
    });
  });
});

describe("plannedSites", () => {
  it("groups the hosts of one site, and not two sites of a shared parent", async () => {
    const rig = await withPages({
      "vpc-basics": [
        page("a", "https://www.example.org/1"),
        page("b", "https://example.org/2"),
        page("c", "https://a.blogs.example/1"),
      ],
      "instance-basics": [
        page("a", "https://lab.example.org/1"),
        page("b", "https://b.blogs.example/1"),
      ],
    });
    expect(
      plannedSites(rig).map(({ name, hosts, topics }) => [name, hosts.length, topics]),
    ).toEqual([
      ["example.org", 3, 2],
      ["a.blogs.example", 1, 1],
      ["b.blogs.example", 1, 1],
    ]);
  });

  it("joins two subdomains only through a listed parent", async () => {
    const rig = await withPages({
      "vpc-basics": [page("a", "https://x.y.example/1"), page("b", "https://z.x.y.example/1")],
      "instance-basics": [page("a", "https://www.y.example/1"), page("b", "https://q.y.example/")],
    });
    expect(plannedSites(rig).map(({ name, hosts }) => [name, hosts.length])).toEqual([
      ["y.example", 4],
    ]);
  });

  it("an approved domain covers its subdomains, and nothing else", async () => {
    const rig = await withPages({
      "vpc-basics": [
        page("a", "https://docs.aws.amazon.com/1"),
        page("b", "https://sub.docs.aws.amazon.com/1"),
        page("c", "https://aws.amazon.com/1"),
        page("d", "https://notdocs.aws.amazon.com/1"),
      ],
    });
    expect(waitingSites(rig)).toEqual([
      { site: "aws.amazon.com", topics: ["vpc-basics"] },
      { site: "notdocs.aws.amazon.com", topics: ["vpc-basics"] },
    ]);
  });

  it("a site is waiting once the policy drops it", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      "rig.yaml",
      "domains: [docs.aws.amazon.com, learn.microsoft.com]",
      "domains: [learn.microsoft.com]",
    );
    expect(waitingSites(await load(files)).map(({ site }) => site)).toContain(
      "docs.aws.amazon.com",
    );
  });
});
