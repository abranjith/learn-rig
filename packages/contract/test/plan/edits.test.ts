import { describe, expect, it } from "vitest";
import {
  applyPlanEdits,
  checkPlanEdits,
  LEARNER_PAGE_REASON,
  type PlanEdit,
  planEditArgsSchema,
  planEditRequestSchema,
  planEditSchema,
  type Rig,
  validateRig,
} from "../../src/index.js";
import {
  apply,
  codesOf,
  course,
  courseFiles,
  lesson,
  opened,
  outline,
  PARTS,
  partsOf,
  requiresOf,
  webRecord,
} from "../helpers/course.js";
import { check, errorsOf } from "../helpers/rig-files.js";

const errors = (rig: Rig) => errorsOf(validateRig(rig, {})).map(({ code }) => code);
const plannedUrls = (rig: Rig, topic: string) =>
  rig.content.get(topic)?.planned.map(({ via }) => (via.type === "web" ? via.url : via.type));

describe("the edit schemas", () => {
  it("the request takes public edits only; the op's arguments also take the range edit", () => {
    const range = { edits: [{ type: "contract-range", range: "^1.3.0" }] };
    expect(planEditRequestSchema.safeParse(range).success).toBe(false);
    expect(planEditSchema.safeParse(range.edits[0]).success).toBe(false);
    expect(planEditArgsSchema.safeParse(range).success).toBe(true);
  });

  it.each([
    ["an unknown type", { type: "rename-topic", topic: "a" }],
    ["an extra key", { type: "remove-topic", topic: "a", force: true }],
    ["a path as an id", { type: "remove-topic", topic: "../a" }],
    ["a control character", { type: "add-page", topic: "a", url: "https://example.org/\0" }],
    ["a depth that isn't one", { type: "drop-depth", chapter: "a", level: "L9" }],
    ["an empty order", { type: "order-parts", parts: [] }],
  ])("refuses %s", (_name, edit) => {
    expect(planEditRequestSchema.safeParse({ edits: [edit] }).success).toBe(false);
  });

  it("takes 1 to 50 edits and at most 16,000 characters", () => {
    const edits = (n: number, url = "https://example.org/") =>
      planEditRequestSchema.safeParse({
        edits: Array.from({ length: n }, () => ({ type: "add-page", topic: "a", url })),
      }).success;
    expect([0, 1, 50, 51].map((n) => edits(n))).toEqual([false, true, true, false]);
    expect(edits(10, `https://example.org/${"x".repeat(1900)}`)).toBe(false);
  });
});

describe("topics and chapters", () => {
  it("removes a topic with its folder, and passes its prerequisites on", async () => {
    const rig = await course({ planned: { water: ["https://example.org/w"] } });
    const { next, notes } = apply(rig, [{ type: "remove-topic", topic: "water" }]);
    expect(outline(next).roots).toEqual(["roots-overview", "soil", "seeds", "roots-boss"]);
    expect(requiresOf(next, "seeds")).toEqual(["soil"]);
    expect(next.content.has("water")).toBe(false);
    expect(next.files.some((file) => file.startsWith("nodes/water/"))).toBe(false);
    expect(notes.map(({ message }) => message)).toEqual([
      'Removed the topic "Topic water".',
      '"Topic seeds" now needs "Topic soil" first.',
    ]);
    expect(errors(next)).toEqual([]);
  });

  it("follows a chain of removed prerequisites until one is left, or none", async () => {
    const rig = await course();
    const gone = apply(rig, [
      { type: "remove-topic", topic: "water" },
      { type: "remove-topic", topic: "seeds" },
    ]).next;
    expect(requiresOf(gone, "shoots")).toEqual(["soil"]);
    const chapter = apply(rig, [{ type: "remove-chapter", chapter: "roots" }]);
    expect(requiresOf(chapter.next, "shoots")).toEqual([]);
    expect(requiresOf(chapter.next, "harvest")).toEqual(["leaves"]);
    const middle = apply(rig, [{ type: "remove-chapter", chapter: "stems" }]).next;
    expect(requiresOf(middle, "harvest")).toEqual(["seeds", "roots-overview"]);
    expect(errors(middle)).toEqual([]);
  });

  it("a removed chapter leaves its parts: one alone, one of several, and one for all", async () => {
    const rig = await course({
      parts: [
        PARTS[0] as object,
        {
          id: "two",
          title: "Two",
          op: "author",
          args: { level: "L1", tracks: ["roots", "stems"] },
        },
        { id: "one", title: "One", op: "author", args: { level: "L2", tracks: ["roots"] } },
      ],
    });
    const { next, codes } = apply(rig, [{ type: "remove-chapter", chapter: "roots" }]);
    expect(partsOf(next)).toEqual([
      ["l0-all", "L0", "all"],
      ["two", "L1", ["stems"]],
    ]);
    expect(codes).toContain("plan.part.removed");
    expect(errors(next)).toEqual([]);
  });

  it("orders topics and chapters, and keeps retired ones behind the active ones", async () => {
    const files = courseFiles();
    const outlineText = JSON.parse(files["curriculum.yaml"] as string);
    outlineText.tracks[0].nodes.splice(1, 0, { id: "old", title: "Old", retired: true });
    outlineText.tracks.splice(1, 0, {
      ...outlineText.tracks[2],
      id: "gone",
      retired: true,
      nodes: [{ id: "g", title: "G" }],
    });
    const rig = await course({ files: { "curriculum.yaml": JSON.stringify(outlineText) } });
    const { next } = apply(rig, [
      {
        type: "order-topics",
        chapter: "roots",
        topics: ["roots-overview", "seeds", "water", "soil", "roots-boss"],
      },
      { type: "order-chapters", chapters: ["fruit", "roots", "stems"] },
    ]);
    expect(Object.keys(outline(next))).toEqual(["fruit", "roots", "stems", "gone"]);
    expect(outline(next).roots).toEqual([
      "roots-overview",
      "seeds",
      "water",
      "soil",
      "roots-boss",
      "old",
    ]);
  });

  it.each<[string, PlanEdit, string]>([
    ["an unknown topic", { type: "remove-topic", topic: "x" }, "plan.topic.unknown"],
    ["an unknown chapter", { type: "remove-chapter", chapter: "x" }, "plan.chapter.unknown"],
    ["an overview", { type: "remove-topic", topic: "roots-overview" }, "plan.topic.role"],
    ["a challenge", { type: "remove-topic", topic: "roots-boss" }, "plan.topic.role"],
    ["the last topic", { type: "remove-topic", topic: "harvest" }, "plan.topic.last"],
    ["a topic with a lesson", { type: "remove-topic", topic: "soil" }, "plan.topic.written"],
    ["a chapter with a lesson", { type: "remove-chapter", chapter: "roots" }, "plan.topic.written"],
    ["a missing chapter", { type: "order-chapters", chapters: ["roots"] }, "plan.order.mismatch"],
    [
      "a chapter named twice",
      { type: "order-chapters", chapters: ["roots", "stems", "fruit", "roots"] },
      "plan.order.mismatch",
    ],
    [
      "a topic of another chapter",
      { type: "order-topics", chapter: "fruit", topics: ["fruit-overview", "soil", "fruit-boss"] },
      "plan.order.mismatch",
    ],
    [
      "a challenge that isn't last",
      {
        type: "order-topics",
        chapter: "fruit",
        topics: ["fruit-overview", "fruit-boss", "harvest"],
      },
      "plan.order.ends",
    ],
  ])("refuses %s", async (_name, edit, code) => {
    const rig = await course({ lessons: { soil: [0] } });
    expect(codesOf(rig, [edit])).toEqual([[0, code]]);
    expect(applyPlanEdits(rig, [edit]).next).toBeUndefined();
  });

  it("keeps the last chapter", async () => {
    const remove = (chapter: string): PlanEdit => ({ type: "remove-chapter", chapter });
    const edits = ["roots", "stems", "fruit"].map(remove);
    expect(codesOf(await course(), edits)).toEqual([[2, "plan.chapter.last"]]);
  });

  it("an approved course refuses them, and names rig revise", async () => {
    const rig = await course({ status: "approved" });
    const { problems } = applyPlanEdits(rig, [
      { type: "remove-topic", topic: "soil" },
      { type: "remove-chapter", chapter: "roots" },
      { type: "order-topics", chapter: "roots", topics: ["a"] },
      { type: "order-chapters", chapters: ["a"] },
      { type: "drop-depth", chapter: "roots", level: "L1" },
    ]);
    expect(problems.map(({ code }) => code)).toEqual(Array(5).fill("plan.approved"));
    expect(problems[0]?.message).toContain("rig revise garden");
  });

  it("each edit sees the ones before it, and every bad edit is reported", async () => {
    const rig = await course();
    const { next } = apply(rig, [
      { type: "remove-topic", topic: "water" },
      {
        type: "order-topics",
        chapter: "roots",
        topics: ["roots-overview", "seeds", "soil", "roots-boss"],
      },
    ]);
    expect(outline(next).roots).toEqual(["roots-overview", "seeds", "soil", "roots-boss"]);
    expect(
      codesOf(rig, [
        { type: "remove-topic", topic: "x" },
        { type: "remove-topic", topic: "water" },
        { type: "remove-topic", topic: "water" },
        { type: "remove-chapter", chapter: "y" },
      ]),
    ).toEqual([
      [0, "plan.topic.unknown"],
      [2, "plan.topic.unknown"],
      [3, "plan.chapter.unknown"],
    ]);
  });

  it("changes nothing in the course it is given", async () => {
    const rig = await course({ planned: { water: ["https://example.org/w"] }, avoid: [] });
    const copy = () => structuredClone({ ...rig, content: [...rig.content], locate: undefined });
    const before = copy();
    apply(rig, [
      { type: "remove-topic", topic: "water" },
      { type: "remove-chapter", chapter: "fruit" },
      { type: "drop-depth", chapter: "roots", level: "L1" },
      { type: "block-site", site: "example.org" },
    ]);
    expect(copy()).toEqual(before);
  });

  it("an order that is already so changes nothing, and says so", async () => {
    const rig = await course();
    const { next, codes } = apply(rig, [
      { type: "order-chapters", chapters: ["roots", "stems", "fruit"] },
      { type: "order-parts", parts: PARTS.map(({ id }) => id) },
    ]);
    expect(codes).toEqual(["plan.unchanged", "plan.unchanged"]);
    expect(next.curriculum).toEqual(rig.curriculum);
  });
});

describe("sites", () => {
  const HOSTS = ["example.org", "www.example.org", "lab.example.org"];
  const page = (host: string) => `https://${host}/a`;
  const threeHosts = { planned: { soil: HOSTS.map(page), water: [page("lab.example.org")] } };
  const block = (site: string): PlanEdit => ({ type: "block-site", site });
  const allow = (site: string): PlanEdit => ({ type: "allow-site", site });

  it("blocks a host below an approved one: its pages go, the others stay", async () => {
    const rig = await course({ ...threeHosts, domains: HOSTS });
    const { next, notes } = apply(rig, [block("LAB.example.org.")]);
    expect(next.research?.avoid).toEqual(["lab.example.org"]);
    expect(next.manifest.sourcePolicy.web.domains).toEqual(["example.org", "www.example.org"]);
    expect(plannedUrls(next, "soil")).toEqual(HOSTS.slice(0, 2).map(page));
    expect(plannedUrls(next, "water")).toEqual([]);
    expect(notes.map(({ message }) => message)).toEqual([
      "Blocked lab.example.org and every site below it.",
      'Removed 2 planned pages on lab.example.org from "Topic soil", "Topic water".',
      "example.org is still allowed.",
      '"Topic water" has no source left.',
    ]);
    expect(errors(next)).toEqual([]);
  });

  it("blocks a parent with everything below it", async () => {
    const rig = await course({
      ...threeHosts,
      domains: [...HOSTS, "badexample.org"],
      startPages: [page("www.example.org"), "https://badexample.org/a"],
    });
    const { next } = apply(rig, [block("https://example.org/some/page")]);
    expect(next.manifest.sourcePolicy.web.domains).toEqual(["badexample.org"]);
    expect(next.manifest.startPages).toEqual(["https://badexample.org/a"]);
    expect(plannedUrls(next, "soil")).toEqual([]);
    const all = apply(next, [block("badexample.org")]).next;
    expect(all.manifest).not.toHaveProperty("startPages");
  });

  it("creates the research notes and raises the range for a course without them", async () => {
    const rig = await course({ contract: "^1.0.0" });
    const { next } = apply(rig, [block("example.org")]);
    expect(next.manifest.contract).toBe("^1.3.0");
    expect(next.research).toEqual({
      leftOut: [],
      references: [],
      questions: [],
      avoid: ["example.org"],
    });
    expect(errors(next)).toEqual([]);
    expect(apply(rig, [allow("example.org")]).next.manifest.contract).toBe("^1.0.0");
  });

  it("refuses while a lesson cites the site, and lists the lessons", async () => {
    const rig = await course({
      status: "approved",
      domains: ["example.org"],
      files: {
        "nodes/soil/sources.yaml": JSON.stringify({
          records: [webRecord("s1", page("lab.example.org")), webRecord("s2", page("example.org"))],
        }),
        "nodes/soil/L0.md": lesson(["s2"]),
        "nodes/soil/L1.md": lesson(["s1"]),
      },
    });
    const { problems } = applyPlanEdits(rig, [block("lab.example.org")]);
    expect(problems).toEqual([
      expect.objectContaining({
        code: "plan.site.cited",
        lessons: [{ topic: "soil", level: "L1" }],
      }),
    ]);
    expect(problems[0]?.message).toContain('"Topic soil" at Practice (L1)');
    expect(problems[0]?.message).toContain("rewrite those lessons");
  });

  it("removes saved sources no lesson cites, and keeps the ones on other sites", async () => {
    const rig = await course({
      domains: ["example.org", "example.com"],
      files: {
        "nodes/soil/sources.yaml": JSON.stringify({
          records: [webRecord("s1", page("example.org")), webRecord("s2", page("example.com"))],
        }),
        "nodes/soil/L0.md": lesson(["s2"]),
      },
    });
    const { next, codes } = apply(rig, [block("example.org")]);
    expect(next.content.get("soil")?.sources.map(({ id }) => id)).toEqual(["s2"]);
    expect(codes).toContain("plan.records.removed");
    expect(errors(next)).toEqual(errors(rig));
  });

  it("allows a blocked site again without bringing its pages back", async () => {
    const rig = await course({ ...threeHosts, domains: ["example.org"] });
    const { next, codes } = apply(rig, [block("example.org"), allow("example.org")]);
    // Nothing is left to write down, so the course gets no research notes.
    expect(next.research).toBeUndefined();
    expect(next.manifest.sourcePolicy.web.domains).toEqual(["example.org"]);
    expect(plannedUrls(next, "soil")).toEqual([]);
    expect(codes).toContain("plan.site.allowed");
    const other = apply(rig, [allow("lab.example.org"), block("lab.example.org")]).next;
    expect(other.manifest.sourcePolicy.web.domains).toEqual(["example.org"]);
    expect(other.research?.avoid).toEqual(["lab.example.org"]);
  });

  it("refuses to allow a site below a blocked one, and says what stays blocked", async () => {
    const rig = await course({ avoid: ["example.org", "x.example.com"] });
    const { problems } = applyPlanEdits(rig, [allow("www.example.org")]);
    expect(problems).toEqual([expect.objectContaining({ code: "plan.site.blocked" })]);
    expect(problems[0]?.message).toContain("Allow example.org first");
    const { notes, next } = apply(rig, [allow("example.com")]);
    expect(notes.at(-1)?.message).toBe("x.example.com stays blocked.");
    expect(next.research?.avoid).toEqual(["example.org", "x.example.com"]);
  });

  it("lists an allowed site even when another entry covers it", async () => {
    const rig = await course({ domains: ["example.org"] });
    expect(apply(rig, [allow("www.example.org")]).next.manifest.sourcePolicy.web.domains).toEqual([
      "example.org",
      "www.example.org",
    ]);
  });

  it("repeating a block or an allow changes nothing", async () => {
    const rig = await course({ avoid: ["example.org"], domains: ["example.com"] });
    const { next, codes } = apply(rig, [block("lab.example.org"), allow("example.com")]);
    expect(codes).toEqual(["plan.unchanged", "plan.unchanged"]);
    expect(next.research).toEqual(rig.research);
    expect(next.manifest).toEqual(rig.manifest);
  });

  it("refuses what is not a site, and more than 100 blocked ones", async () => {
    expect(codesOf(await course(), [block("localhost"), allow("192.0.2.1")])).toEqual([
      [0, "plan.site.invalid"],
      [1, "plan.site.invalid"],
    ]);
    const avoid = Array.from({ length: 100 }, (_, n) => `s${n}.example.org`);
    expect(codesOf(await course({ avoid }), [block("example.com")])).toEqual([
      [0, "plan.site.invalid"],
    ]);
  });
});

describe("pages", () => {
  const add = (url: string, topic = "soil"): PlanEdit => ({ type: "add-page", topic, url });
  const remove = (url: string, topic = "soil"): PlanEdit => ({ type: "remove-page", topic, url });

  it("saves the opened page with its final address", async () => {
    const rig = await course({ contract: "^1.1.0" });
    const pages = new Map([
      [0, opened("https://www.example.org/final", { published: "2025-01-02" })],
    ]);
    const { next, notes } = apply(rig, [add("https://example.org/a#part")], pages);
    expect(next.content.get("soil")?.planned).toEqual([
      expect.objectContaining({
        id: "a-page-about-it",
        via: { type: "web", tool: "web", url: "https://www.example.org/final" },
        title: "A page about it",
        why: LEARNER_PAGE_REASON,
        published: "2025-01-02",
        chars: 4000,
      }),
    ]);
    expect(next.manifest.contract).toBe("^1.3.0");
    expect(notes).toHaveLength(1);
  });

  it("without the page there is no result yet, but later edits are still checked", async () => {
    const rig = await course();
    const { problems, next } = applyPlanEdits(rig, [
      add("https://example.org/a"),
      remove("https://example.org/a"),
      remove("https://example.org/b"),
    ]);
    expect(next).toBeUndefined();
    expect(problems.map(({ index, code }) => [index, code])).toEqual([[2, "plan.page.unknown"]]);
    expect(checkPlanEdits(rig, [add("https://example.org/a")])).toEqual([]);
  });

  it.each([
    ["http", "http://example.org/a"],
    ["a user name", "https://me@example.org/a"],
    ["a port", "https://example.org:8443/a"],
    ["an IP address", "https://192.0.2.1/a"],
    ["a list of search results", "https://example.org/search?q=soil"],
    ["no address", "soil"],
  ])("refuses %s", async (_name, url) => {
    expect(codesOf(await course(), [add(url)])).toEqual([[0, "plan.page.invalid"]]);
  });

  it("refuses a duplicate, also one that shows only after a redirect", async () => {
    const rig = await course({ planned: { soil: ["https://example.org/a"] } });
    expect(codesOf(rig, [add("https://example.org/a#x")])).toEqual([[0, "plan.page.duplicate"]]);
    const pages = new Map([[0, opened("https://example.org/a")]]);
    expect(codesOf(rig, [add("https://example.org/old")], pages)).toEqual([
      [0, "plan.page.duplicate"],
    ]);
    expect(codesOf(rig, [add("https://example.org/a", "water")])).toEqual([]);
  });

  it("refuses a blocked site, a full topic and a challenge", async () => {
    const rig = await course({
      avoid: ["example.org"],
      planned: { soil: Array.from({ length: 12 }, (_, n) => `https://example.com/${n}`) },
    });
    expect(
      codesOf(rig, [
        add("https://www.example.org/a", "water"),
        add("https://example.com/new"),
        add("https://example.com/new", "roots-boss"),
      ]),
    ).toEqual([
      [0, "plan.site.blocked"],
      [1, "plan.page.invalid"],
      [2, "plan.topic.role"],
    ]);
    const allowed = [
      { type: "allow-site", site: "example.org" } as const,
      add("https://www.example.org/a", "water"),
    ];
    expect(codesOf(rig, allowed)).toEqual([]);
  });

  it("removes a page by its stored address or as it was typed", async () => {
    const rig = await course({
      planned: { soil: ["https://example.org/a%20b", "https://x.example/"] },
    });
    const { next, codes } = apply(rig, [
      remove("https://example.org/a b#part"),
      remove("https://x.example"),
    ]);
    expect(plannedUrls(next, "soil")).toEqual([]);
    expect(codes).toEqual(["plan.page.removed", "plan.page.removed", "plan.topic.no-source"]);
  });

  it("says a page's site waits on an approved course, unless it is allowed in the same list", async () => {
    const rig = await course({ status: "approved" });
    const pages = new Map([[0, opened("https://example.org/a")]]);
    const waiting = apply(rig, [add("https://example.org/a")], pages);
    expect(waiting.notes.at(-1)).toMatchObject({ kind: "warning", code: "plan.site.waiting" });
    expect(waiting.notes.at(-1)?.message).toContain("rig approve garden");
    expect(errors(waiting.next)).toEqual([]);
    const allowed = apply(
      rig,
      [add("https://example.org/a"), { type: "allow-site", site: "example.org" }],
      pages,
    );
    expect(allowed.codes).not.toContain("plan.site.waiting");
    const proposed = apply(await course(), [add("https://example.org/a")], pages);
    expect(proposed.codes).not.toContain("plan.site.waiting");
  });
});

it("the course after a mixed list loads without problems", async () => {
  const files = courseFiles({ planned: { soil: ["https://lab.example.org/a"] } });
  const { result } = await check(files);
  const { next } = apply(result.rig as Rig, [
    { type: "remove-chapter", chapter: "fruit" },
    { type: "drop-depth", chapter: "roots", level: "L1" },
    { type: "block-site", site: "lab.example.org" },
    { type: "order-chapters", chapters: ["stems", "roots"] },
  ]);
  expect(errors(next)).toEqual([]);
});
