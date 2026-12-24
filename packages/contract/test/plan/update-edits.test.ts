import { describe, expect, it } from "vitest";
import {
  type ChangeSet,
  changeSetSchema,
  courseUpdate,
  type PlanEdit,
  planEditArgsSchema,
  planEditFlag,
  planEditRequestSchema,
  type Rig,
  validateRig,
} from "../../src/index.js";
import { applyPlanEdits } from "../../src/plan/edits.js";
import { apply, codesOf, course, lesson, opened, plannedPage } from "../helpers/course.js";
import { check, errorsOf, paperRigFiles, withUpdate } from "../helpers/rig-files.js";

const errors = (rig: Rig) => errorsOf(validateRig(rig, {})).map(({ code }) => code);
const aws = async () =>
  (await check(withUpdate(await paperRigFiles("aws-mini")))).result.rig as Rig;
const setOf = (rig: Rig) => rig.curriculum?.pendingChangeSet;
const partIds = (rig: Rig) =>
  (setOf(rig)?.changes ?? []).flatMap((change) =>
    change.type === "add-phase"
      ? [`${change.phase.id}:${change.phase.args.level ?? "-"}:${change.phase.args.tracks}`]
      : [],
  );
const pagesOf = (rig: Rig, topic: string) =>
  setOf(rig)
    ?.sources?.find(({ node }) => node === topic)
    ?.planned.map(({ id }) => id);

const BASE = [{ id: "base", title: "First look", op: "author", args: { level: "L0" } }];
async function garden(changes?: readonly object[], extra: object = {}, options: object = {}) {
  const rig = await course({
    status: "approved",
    contract: "^1.4.0",
    parts: BASE,
    domains: ["docs.example.org"],
    ...options,
  });
  if (rig.curriculum === undefined || changes === undefined) return rig;
  const pendingChangeSet: ChangeSet = changeSetSchema.parse({ note: "More.", changes, ...extra });
  return { ...rig, curriculum: { ...rig.curriculum, pendingChangeSet } };
}
const node = (id: string, extra: object = {}) => ({ id, title: `Topic ${id}`, ...extra });
const add = (track: string, id: string, extra: object = {}, after?: string) => ({
  type: "add",
  track,
  node: node(id, extra),
  ...(after === undefined ? {} : { after }),
});
const deepen = (tracks: string[], extra: object = {}) => ({
  type: "deepen" as const,
  tracks,
  ...extra,
});

describe("deepen", () => {
  it("plans each chapter's next depth, and marks that sources are looked for", async () => {
    const rig = await garden();
    const { problems, next } = applyPlanEdits(rig, [deepen(["roots", "stems"])]);
    expect(problems).toEqual([]);
    expect(setOf(next as Rig)).toMatchObject({
      note: "Go deeper: Chapter roots, Chapter stems",
      sources: [],
    });
    expect(partIds(next as Rig)).toEqual(["l1-roots-stems:L1:roots,stems"]);
    expect(errors(next as Rig)).toEqual([]);
  });

  it("brings the depths in between, and none of the sources with noResearch", async () => {
    const rig = await garden();
    const next = applyPlanEdits(rig, [deepen(["roots"], { to: "L2", noResearch: true })])
      .next as Rig;
    expect(partIds(next)).toEqual(["l1-roots:L1:roots", "l2-roots:L2:roots"]);
    expect(setOf(next)).not.toHaveProperty("sources");
  });

  it("merges into the changes that wait, and keeps their note and sources", async () => {
    const sources = [{ node: "worms", planned: [plannedPage("https://docs.example.org/w", "w")] }];
    const rig = applyPlanEdits(await garden([add("roots", "worms")], { sources }), [
      deepen(["stems"]),
    ]).next as Rig;
    const next = applyPlanEdits(rig, [deepen(["roots"], { to: "L1" })]).next as Rig;
    expect(setOf(next)).toMatchObject({ note: "More.", sources });
    expect(setOf(next)?.changes.map(({ type }) => type)).toEqual(["add", "add-phase"]);
    expect(partIds(next)).toEqual(["l1-roots-stems:L1:roots,stems"]);
    expect(errors(next)).toEqual([]);
    // The same request twice has nothing left to plan at that depth.
    expect(applyPlanEdits(next, [deepen(["roots"], { to: "L1" })]).problems[0]?.message).toContain(
      "already has",
    );
  });

  it("goes deeper in a chapter that is only planned", async () => {
    const track = {
      id: "tools",
      title: "Tools",
      nodes: [node("spade"), node("tools-boss", { role: "boss" })],
    };
    const rig = await garden([{ type: "add-track", track }]);
    expect(partIds(applyPlanEdits(rig, [deepen(["tools"])]).next as Rig)).toEqual([
      "l1-tools:L1:tools",
    ]);
  });

  it("refuses what it can't plan", async () => {
    const rig = await garden();
    const code = (r: Rig, edit: object) => applyPlanEdits(r, [edit as never]).problems[0];
    expect(code(rig, deepen(["nope"]))?.code).toBe("plan.chapter.unknown");
    expect(code(rig, deepen(["roots"], { to: "L3" }))?.code).toBe("plan.depth.unknown");
    expect(code(rig, deepen(["roots"], { to: "L0" }))?.message).toBe(
      "Chapter roots already has Overview (L0)",
    );
    const all = await garden(
      undefined,
      {},
      {
        parts: [0, 1, 2].map((n) => ({
          id: `l${n}`,
          title: `Depth ${n}`,
          op: "author",
          args: { level: `L${n}` },
        })),
      },
    );
    for (const to of [undefined, "L1"]) {
      expect(code(all, deepen(["roots"], { ...(to ? { to } : {}) }))?.message).toBe(
        "Chapter roots already has every depth this course offers",
      );
    }
    expect(code(await course(), deepen(["roots"]))?.code).toBe("plan.update.proposed");
    expect(code(await garden([{ type: "retire", id: "gone" }]), deepen(["roots"]))?.code).toBe(
      "plan.update.stale",
    );
  });

  it("is only for learn-rig's own commands", () => {
    const args = { edits: [deepen(["roots"])] };
    expect(planEditRequestSchema.safeParse(args).success).toBe(false);
    expect(planEditArgsSchema.safeParse(args).success).toBe(true);
  });

  it("raises the contract range when the course needs it", async () => {
    const rig = await garden(undefined, {}, { contract: "^1.1.0" });
    const next = applyPlanEdits(rig, [deepen(["roots"])]).next;
    expect(next?.manifest.contract).toBe("^1.4.0");
  });
});

describe("discard-update", () => {
  it("drops the whole set and keeps the range", async () => {
    const rig = await aws();
    const { next, notes } = apply(rig, [{ type: "discard-update" }]);
    expect(courseUpdate(next)).toBeNull();
    expect(next.curriculum).not.toHaveProperty("pendingChangeSet");
    expect(next.curriculum?.tracks).toEqual(rig.curriculum?.tracks);
    expect(next.manifest).toEqual(rig.manifest);
    expect(notes.map(({ message }) => message)).toEqual([
      "The waiting changes were dropped; the course is as it was.",
    ]);
  });

  it("refuses without changes, also the second time", async () => {
    const discard: PlanEdit = { type: "discard-update" };
    expect(codesOf(await garden(), [discard])).toEqual([[0, "plan.update.none"]]);
    expect(codesOf(await aws(), [discard, discard])).toEqual([[1, "plan.update.none"]]);
  });
});

describe("remove-new", () => {
  const remove = (id: string): PlanEdit => ({ type: "remove-new", id });

  it("removes a new chapter with its sources, parts and sites", async () => {
    const { next } = apply(await aws(), [remove("security")]);
    expect(setOf(next)?.changes.map(({ type }) => type)).toEqual(["add-phase"]);
    expect(partIds(next)).toEqual([expect.stringMatching(/:L1:compute$/)]);
    expect(setOf(next)?.sources?.map((entry) => entry.node)).toEqual(["instance-basics"]);
    expect(setOf(next)).not.toHaveProperty("sites");
    expect(errors(next)).toEqual([]);
  });

  it("refuses a chapter's overview, challenge and last topic", async () => {
    const rig = await aws();
    expect(codesOf(rig, [remove("security-overview")])).toEqual([[0, "plan.topic.role"]]);
    expect(codesOf(rig, [remove("security-boss")])).toEqual([[0, "plan.topic.role"]]);
    expect(codesOf(rig, [remove("identity-policies")])).toEqual([[0, "plan.topic.last"]]);
  });

  it("refuses a topic the changes don't add, and a course without changes", async () => {
    expect(codesOf(await aws(), [remove("instance-basics")])).toEqual([[0, "plan.update.unknown"]]);
    expect(codesOf(await garden(), [remove("roots")])).toEqual([[0, "plan.update.none"]]);
  });

  it("drops the set with its last change", async () => {
    const rig = await garden([add("roots", "worms")], { sources: [] });
    const { next } = apply(rig, [remove("worms")]);
    expect(courseUpdate(next)).toBeNull();
  });

  it("passes on what the topic needed, and where it stood", async () => {
    const rig = await garden([
      add("roots", "worms", { requires: ["soil"] }, "soil"),
      add("roots", "mulch", { requires: ["worms", "water"] }, "worms"),
      { type: "requires", id: "seeds", requires: ["water", "soil", "worms"] },
      { type: "requires", id: "leaves", requires: ["worms"] },
    ]);
    const { next } = apply(rig, [remove("worms")]);
    expect(setOf(next)?.changes).toEqual([
      expect.objectContaining({ type: "add", after: "soil" }),
      // `seeds` needs what it needed before, so its change is gone.
      { type: "requires", id: "leaves", requires: ["soil"] },
    ]);
    expect(setOf(next)?.changes[0]).toMatchObject({ node: { requires: ["soil", "water"] } });
  });

  it("finds a topic by the name the changes give it, and cleans up orders", async () => {
    const order = ["roots-overview", "soil", "water", "seeds", "bugs", "roots-boss"];
    const rig = await garden([
      add("roots", "worms"),
      { type: "rename", id: "worms", newId: "bugs" },
      { type: "reorder", track: "roots", order },
      { type: "retire", id: "leaves" },
      { type: "requires", id: "harvest", requires: ["roots-overview"] },
    ]);
    const { next } = apply(rig, [remove("bugs")]);
    expect(setOf(next)?.changes.map(({ type }) => type)).toEqual(["retire", "requires"]);
  });

  it("drops a part that only the topic needed", async () => {
    const parts = [
      { id: "l0", title: "First", op: "author", args: { level: "L0", tracks: ["stems", "fruit"] } },
    ];
    const lessons = {
      "roots-overview": [0],
      soil: [0],
      water: [0],
      seeds: [0],
    };
    const phase = {
      type: "add-phase",
      phase: { id: "l0-roots", title: "x", op: "author", args: { level: "L0", tracks: ["roots"] } },
    };
    const rig = await garden(
      [add("roots", "worms"), add("stems", "bark"), phase],
      {},
      {
        parts,
        lessons,
      },
    );
    const { next } = apply(rig, [remove("worms")]);
    expect(setOf(next)?.changes.map(({ type }) => type)).toEqual(["add"]);
  });
});

describe("pages and sites of the waiting changes", () => {
  const url = "https://auth.example.net/guide";
  const page = new Map([[0, opened(url)]]);

  it("adds a page to a topic of the changes, with its site", async () => {
    const rig = await aws();
    const { next, codes } = apply(
      rig,
      [{ type: "add-page", topic: "identity-policies", url }],
      page,
    );
    expect(pagesOf(next, "identity-policies")).toEqual([
      "policy-evaluation",
      "access-control",
      "a-page-about-it",
    ]);
    expect(setOf(next)?.sites).toEqual(["auth.example.net", "owasp.org"]);
    expect(next.manifest).toEqual(rig.manifest);
    expect(next.content.get("identity-policies")).toBeUndefined();
    expect(codes).toEqual(["plan.page.added"]);
    expect(errors(next)).toEqual([]);
  });

  it("adds a page to a topic outside the changes the way it did before", async () => {
    const rig = await garden([add("roots", "worms")], { sources: [] });
    const { next } = apply(rig, [{ type: "add-page", topic: "soil", url }], page);
    expect(setOf(next)?.sources).toEqual([]);
    expect(next.content.get("soil")?.planned).toHaveLength(1);
  });

  it("removes a page, warns about the last one and drops the site it needed", async () => {
    const rig = await aws();
    const urls = setOf(rig)?.sources?.[1]?.planned.map(({ via }) =>
      via.type === "web" ? via.url : "",
    ) as string[];
    const edits = urls.map(
      (address): PlanEdit => ({ type: "remove-page", topic: "identity-policies", url: address }),
    );
    const { next, codes } = apply(rig, edits);
    expect(pagesOf(next, "identity-policies")).toBeUndefined();
    expect(setOf(next)).not.toHaveProperty("sites");
    expect(codes).toContain("plan.topic.no-source");
    expect(codesOf(rig, [{ type: "remove-page", topic: "identity-policies", url }])).toEqual([
      [0, "plan.page.unknown"],
    ]);
  });

  it("refuses a page that is there already, in the changes or the course", async () => {
    const rig = await garden(
      [add("roots", "worms")],
      { sources: [{ node: "soil", planned: [plannedPage("https://docs.example.org/b", "b")] }] },
      { planned: { soil: ["https://docs.example.org/a"] } },
    );
    for (const path of ["a", "b"]) {
      const edit: PlanEdit = {
        type: "add-page",
        topic: "soil",
        url: `https://docs.example.org/${path}`,
      };
      expect(codesOf(rig, [edit])).toEqual([[0, "plan.page.duplicate"]]);
    }
  });

  it("blocks a site in the changes too, and allows one", async () => {
    const rig = await aws();
    const blocked = apply(rig, [{ type: "block-site", site: "owasp.org" }]).next;
    expect(pagesOf(blocked, "identity-policies")).toEqual(["policy-evaluation"]);
    expect(setOf(blocked)).not.toHaveProperty("sites");
    expect(errors(blocked)).toEqual([]);
    const allowed = apply(rig, [{ type: "allow-site", site: "owasp.org" }]).next;
    expect(setOf(allowed)).not.toHaveProperty("sites");
    expect(allowed.manifest.sourcePolicy.web.domains).toContain("owasp.org");
    expect(errors(allowed)).toEqual([]);
  });

  it("takes several of these edits in one list", async () => {
    const { next } = apply(
      await aws(),
      [
        { type: "block-site", site: "owasp.org" },
        { type: "add-page", topic: "identity-policies", url },
      ],
      new Map([[1, opened(url)]]),
    );
    expect(pagesOf(next, "identity-policies")).toEqual(["policy-evaluation", "a-page-about-it"]);
    expect(setOf(next)?.sites).toEqual(["auth.example.net"]);
    expect(errors(next)).toEqual([]);
  });

  it("changes nothing when one edit of a list is bad", async () => {
    const result = applyPlanEdits(await aws(), [
      { type: "remove-new", id: "security" },
      { type: "remove-topic", topic: "nope" },
    ]);
    expect(result.next).toBeUndefined();
    expect(result.problems.map(({ index }) => index)).toEqual([1]);
  });

  it("leaves outdated changes alone when another edit is made", async () => {
    const rig = await garden([{ type: "retire", id: "gone" }]);
    const { next } = apply(rig, [{ type: "block-site", site: "example.net" }]);
    expect(setOf(next)).toEqual(setOf(rig));
  });
});

describe("answer-request", () => {
  const files = {
    "nodes/soil/sources.yaml": JSON.stringify({
      records: [],
      requests: [
        { site: "a.example.net", reason: "Charts.", depth: "L0" },
        { site: "b.example.org", reason: "Tables.", depth: "L1" },
      ],
    }),
    "nodes/water/sources.yaml": JSON.stringify({
      records: [],
      requests: [{ site: "a.example.net", reason: "Numbers.", depth: "L0" }],
    }),
  };
  const asked = (extra: object = {}) =>
    garden(undefined, {}, { files, lessons: { soil: [0], water: [0] }, ...extra });
  const answer = (host: string, value: "allow" | "refuse" | "dismiss"): PlanEdit => ({
    type: "answer-request",
    target: { type: "site", host },
    answer: value,
  });
  const requests = (rig: Rig) =>
    ["soil", "water"].map((id) =>
      rig.content.get(id)?.requests.map((r) => ("site" in r ? r.site : r.page)),
    );

  it("allows a site and keeps the requests", async () => {
    const rig = await asked({ avoid: ["a.example.net"] });
    const { next } = apply(rig, [answer("a.example.net", "allow")]);
    expect(next.manifest.sourcePolicy.web.domains).toContain("a.example.net");
    expect(next.research?.avoid).toEqual([]);
    expect(requests(next)).toEqual(requests(rig));
  });

  it("refuses a site: blocks it and deletes its requests only", async () => {
    const { next, codes } = apply(await asked(), [answer("a.example.net", "refuse")]);
    expect(next.research?.avoid).toEqual(["a.example.net"]);
    expect(requests(next)).toEqual([["b.example.org"], []]);
    expect(codes).toEqual(["plan.site.blocked", "plan.request.removed"]);
  });

  it("doesn't refuse a site a lesson cites", async () => {
    const rig = await asked({
      domains: ["a.example.net"],
      files: {
        ...files,
        "nodes/seeds/L0.md": lesson(["page"]),
        "nodes/seeds/sources.yaml": JSON.stringify({
          records: [
            {
              id: "page",
              via: { type: "web", tool: "WebFetch", url: "https://a.example.net/x" },
              fetchedAt: "2026-12-10T12:00:00Z",
              hash: `sha256:${"0".repeat(64)}`,
            },
          ],
        }),
      },
    });
    expect(codesOf(rig, [answer("a.example.net", "refuse")])).toEqual([[0, "plan.site.cited"]]);
  });

  it("dismisses the requests of an allowed site, and no others", async () => {
    const rig = await asked({ domains: ["example.net"] });
    expect(requests(apply(rig, [answer("a.example.net", "dismiss")]).next)).toEqual([
      ["b.example.org"],
      [],
    ]);
    expect(codesOf(rig, [answer("b.example.org", "dismiss")])).toEqual([[0, "plan.request.open"]]);
    expect(codesOf(rig, [answer("c.example.net", "dismiss")])).toEqual([
      [0, "plan.request.unknown"],
    ]);
    expect(codesOf(rig, [answer("not a site", "allow")])).toEqual([[0, "plan.site.invalid"]]);
  });

  describe("for pages", () => {
    const url = "https://wiki.example.net/p";
    const withPages = (extra: object = {}) =>
      asked({
        files: Object.fromEntries(
          ["soil", "water"].map((id) => [
            `nodes/${id}/sources.yaml`,
            JSON.stringify({
              records: [],
              requests: [{ page: url, reason: "Details.", depth: "L0" }],
            }),
          ]),
        ),
        ...extra,
      });
    const target = (node?: string) => ({
      type: "page" as const,
      url,
      ...(node === undefined ? {} : { node }),
    });
    const edit = (value: "allow" | "refuse" | "dismiss", node?: string): PlanEdit => ({
      type: "answer-request",
      target: target(node),
      answer: value,
    });
    const planned = (rig: Rig, id: string) => rig.content.get(id)?.planned.length;

    it("adds the page to one topic, or to every topic that asked, with its site", async () => {
      const rig = await withPages();
      const page = new Map([[0, opened(url)]]);
      const one = apply(rig, [edit("allow", "soil")], page).next;
      expect([planned(one, "soil"), planned(one, "water")]).toEqual([1, 0]);
      expect(one.manifest.sourcePolicy.web.domains).toContain("wiki.example.net");
      const all = apply(rig, [edit("allow")], page).next;
      expect([planned(all, "soil"), planned(all, "water")]).toEqual([1, 1]);
      expect(errors(all).filter((code) => !code.startsWith("layer."))).toEqual([]);
    });

    it("follows a page that moved", async () => {
      const moved = "https://wiki.example.net/new";
      const { next } = apply(
        await withPages(),
        [edit("allow", "soil")],
        new Map([[0, opened(moved)]]),
      );
      expect(requests(next)).toEqual([[moved], [url]]);
    });

    it("waits for the page to be opened", async () => {
      const result = applyPlanEdits(await withPages(), [edit("allow")]);
      expect(result).toMatchObject({ problems: [] });
      expect(result.next).toBeUndefined();
    });

    it("refuses one topic's request and blocks nothing", async () => {
      const { next } = apply(await withPages(), [edit("refuse", "soil")]);
      expect(requests(next)).toEqual([[], [url]]);
      expect(next.research).toBeUndefined();
    });

    it("dismisses only a page that is planned", async () => {
      const rig = await withPages();
      expect(codesOf(rig, [edit("dismiss", "soil")])).toEqual([[0, "plan.request.open"]]);
      const added = apply(rig, [edit("allow", "soil")], new Map([[0, opened(url)]])).next;
      expect(requests(apply(added, [edit("dismiss", "soil")]).next)).toEqual([[], [url]]);
      expect(codesOf(rig, [edit("refuse", "seeds")])).toEqual([[0, "plan.request.unknown"]]);
    });
  });
});

describe("the flags of the new edits", () => {
  it.each<[PlanEdit, readonly string[]]>([
    [{ type: "discard-update" }, ["discard-changes"]],
    [{ type: "remove-new", id: "security" }, ["remove-new", "security"]],
    [
      {
        type: "answer-request",
        target: { type: "site", host: "a.example.net" },
        answer: "allow",
      },
      ["allow-request", "a.example.net"],
    ],
    [
      {
        type: "answer-request",
        target: { type: "page", url: "https://a.example.net/x y", node: "soil" },
        answer: "refuse",
      },
      ["refuse-request", "soil=https://a.example.net/x%20y"],
    ],
    [
      {
        type: "answer-request",
        target: { type: "page", url: "https://a.example.net/x" },
        answer: "dismiss",
      },
      ["dismiss-request", "https://a.example.net/x"],
    ],
  ])("%j", (edit, flag) => {
    expect(planEditRequestSchema.safeParse({ edits: [edit] }).success).toBe(true);
    expect(planEditFlag(edit)).toEqual(flag);
  });
});
