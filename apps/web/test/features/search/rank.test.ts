import { describe, expect, it } from "vitest";
import {
  groupItems,
  highlightRanges,
  itemKey,
  type LessonHit,
  normalize,
  rankItems,
} from "../../../src/features/search/rank.js";
import {
  type CourseEntry,
  REGISTRY,
  type WordEntry,
} from "../../../src/features/search/registry.js";
import { rig } from "../../support/fake-api.js";

const hit = (title: string, nodeId = title.toLowerCase().replace(/\W+/g, "-")): LessonHit => ({
  rigUuid: rig.uuid,
  rigId: rig.id,
  docType: "node",
  nodeId,
  level: null,
  bridgeId: null,
  title,
  snippet: { text: `About ${title}`, highlights: [] },
});
const course = (title: string, id = title): CourseEntry => ({
  id,
  title,
  description: "1 chapter",
  keywords: [id],
  target: `/courses/${id}`,
  available: true,
});
const word = (title: string, description = "Meaning"): WordEntry => ({
  id: title,
  title,
  description,
  keywords: [],
  word: { id: title, term: title, meaning: description },
});
const none = { courses: [], pages: [], words: [] };
const titles = (ranked: ReturnType<typeof rankItems>) =>
  ranked.map((r) => (r.item.type === "lessons" ? r.item.hit.title : r.item.entry.title));

describe("normalize", () => {
  it.each([
    ["Évaluer ", "evaluer"],
    ["  Two   words\t", "two words"],
    ["ÅNGSTRÖM", "angstrom"],
    ["", ""],
  ])("normalize(%j) is %j", (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });
});

describe("rankItems", () => {
  it("puts exact before prefix before contains", () => {
    const ranked = rankItems("review", [hit("Spaced repetition and review"), hit("Memory")], {
      courses: [],
      pages: REGISTRY,
      words: [],
    });
    expect(titles(ranked).slice(0, 3)).toEqual([
      "Review",
      "Start review",
      "Spaced repetition and review",
    ]);
    expect(ranked.map((r) => r.tier)).toEqual([...ranked.map((r) => r.tier)].sort());
    expect(titles(ranked)).toContain("Memory");
  });

  it("keeps the API's relative order for lessons", () => {
    const ranked = rankItems("zz", [hit("Gamma"), hit("Alpha"), hit("Beta")], none);
    expect(titles(ranked)).toEqual(["Gamma", "Alpha", "Beta"]);
    expect(ranked.map((r) => r.order)).toEqual([0, 1, 2]);
  });

  it("breaks ties by type order, then title", () => {
    const ranked = rankItems("map", [hit("Map")], {
      courses: [course("Map", "b")],
      pages: [],
      words: [word("Map")],
    });
    expect(ranked.map((r) => r.item.type)).toEqual(["courses", "lessons", "words"]);
    const sameType = rankItems("a", [], {
      courses: [course("Ab", "x"), course("Aa", "x")],
      pages: [],
      words: [],
    });
    // Same tier and type: list order first, then title.
    expect(titles(sameType)).toEqual(["Ab", "Aa"]);
  });

  it("matches keywords and descriptions, ignoring accents", () => {
    const ranked = rankItems("night", [], { ...none, pages: REGISTRY });
    expect(titles(ranked)).toEqual(["Switch to Graphite"]);
    expect(rankItems("café", [], { ...none, words: [word("Cafe")] })).toHaveLength(1);
    expect(
      titles(rankItems("group", [], { ...none, words: [word("Chapter", "A group of topics")] })),
    ).toEqual(["Chapter"]);
  });

  it("treats a word in the title as a prefix match", () => {
    const [first] = rankItems("grap", [], { ...none, pages: REGISTRY });
    expect(first?.tier).toBe(1);
    expect(first?.title).toEqual({ text: "Switch to Graphite", highlights: [[10, 14]] });
  });

  it("returns nothing for a query that matches nothing or is blank", () => {
    expect(rankItems("qqqqzz", [], { ...none, pages: REGISTRY })).toEqual([]);
    expect(rankItems("   ", [hit("Any")], { ...none, pages: REGISTRY })).toEqual([]);
  });

  it("is deterministic", () => {
    const input = [hit("B"), hit("A")] as const;
    const entries = { courses: [course("A")], pages: REGISTRY, words: [word("A")] };
    expect(rankItems("a", input, entries)).toEqual(rankItems("a", input, entries));
  });
});

describe("groupItems", () => {
  const ranked = rankItems(
    "t",
    Array.from({ length: 8 }, (_, i) => hit(`Topic ${i}`)),
    { courses: [course("Tools")], pages: REGISTRY, words: [word("Topic"), word("Task")] },
  );

  it("limits each group in 'all' and orders groups by their best item", () => {
    const groups = groupItems(ranked, "all", 5);
    for (const group of groups) expect(group.items.length).toBeLessThanOrEqual(5);
    expect(groups.find((g) => g.type === "lessons")?.items).toHaveLength(5);
    const firstOf = groups.map((g) => ranked.indexOf(g.items[0] as (typeof ranked)[number]));
    expect(firstOf).toEqual([...firstOf].sort((a, b) => a - b));
  });

  it("gives one unlimited group for one type, and none when it is empty", () => {
    expect(groupItems(ranked, "lessons", 5)).toEqual([
      { type: "lessons", items: ranked.filter((r) => r.item.type === "lessons") },
    ]);
    expect(groupItems(ranked, "lessons", 5)[0]?.items).toHaveLength(8);
    expect(groupItems([], "words", 5)).toEqual([]);
    expect(groupItems([], "all", 5)).toEqual([]);
  });
});

describe("highlightRanges", () => {
  it.each<[string, string, [number, number][]]>([
    ["Évaluer le modèle", "eval", [[0, 4]]],
    ["Modèle", "modele", [[0, 6]]],
    ["banana", "ana", [[1, 6]]],
    ["Start review", "start review", [[0, 12]]],
    ["Start  review", "review", [[7, 13]]],
    ["A📖b café", "cafe", [[5, 9]]],
    ["Nothing", "zz", []],
    ["Anything", "  ", []],
  ])("highlights %j for %j", (text, query, expected) => {
    expect(highlightRanges(text, query)).toEqual(expected);
  });

  it("keeps offsets on the original text with decomposed accents", () => {
    const text = "Cafe\u0301 au lait";
    const [range] = highlightRanges(text, "au");
    expect(text.slice(...(range as [number, number]))).toBe("au");
  });
});

it("builds unique item keys", () => {
  const keys = rankItems(
    "t",
    [hit("Topic", "a"), { ...hit("Topic", "a"), docType: "layer", level: 1 }],
    {
      courses: [course("Tools")],
      pages: REGISTRY,
      words: [word("Topic")],
    },
  ).map((r) => itemKey(r.item));
  expect(new Set(keys).size).toBe(keys.length);
});

it.each([
  ["plant", "Your journey"],
  ["rank", "Your journey"],
  ["stickers", "Sticker book"],
])("finds %s in the page index", (query, page) => {
  expect(titles(rankItems(query, [], { ...none, pages: REGISTRY }))).toContain(page);
});
