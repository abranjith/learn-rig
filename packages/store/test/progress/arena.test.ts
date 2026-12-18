import { beforeEach, describe, expect, it } from "vitest";
import {
  aliasesFrom,
  deriveMastery,
  deriveXp,
  firstPassingGrades,
  NO_ALIASES,
  type NodeTrack,
  PROGRESS_RULES,
} from "../../src/index.js";
import { ev, OTHER_RIG, RIG } from "../support/events.js";

beforeEach(() => ev.reset());

const BOSS = "boss";
const SCENARIO = "sc-boss";
const tracks = new Map<string, NodeTrack>([
  ["intro", { trackId: "t1", role: "concept" }],
  ["deep", { trackId: "t1", role: "concept" }],
  ["map", { trackId: "t1", role: "overview" }],
  [BOSS, { trackId: "t1", role: "boss" }],
  ["elsewhere", { trackId: "t2", role: "concept" }],
]);
const mastery = (
  events: ReturnType<typeof ev.read>[],
  options: { tracks?: Map<string, NodeTrack>; aliases?: typeof NO_ALIASES } = {},
) =>
  deriveMastery({
    rigUuid: RIG,
    events,
    reviewStates: [],
    aliases: options.aliases ?? NO_ALIASES,
    tracks: options.tracks,
  });

describe("boss XP", () => {
  it("earns bossPassXp once for the first passing grade of a scenario", () => {
    const events = [
      ev.graded(BOSS, SCENARIO, false),
      ev.graded(BOSS, SCENARIO, true, { roundNo: 2 }),
      ev.graded(BOSS, SCENARIO, true, { submissionId: 2 }),
      ev.graded(BOSS, "sc-other", false),
    ];
    expect(PROGRESS_RULES.bossPassXp).toBe(50);
    expect([...firstPassingGrades(events, NO_ALIASES)]).toEqual([2]);
    expect(deriveXp(events, NO_ALIASES)).toBe(50);
  });

  it("counts a renamed scenario once, and keeps two rigs apart", () => {
    const aliases = aliasesFrom([
      { rigUuid: RIG, entity: "item", aliasId: "sc-old", canonicalId: SCENARIO },
    ]);
    const events = [
      ev.graded(BOSS, "sc-old", true),
      ev.graded(BOSS, SCENARIO, true),
      ev.graded(BOSS, SCENARIO, true, { rigUuid: OTHER_RIG }),
    ];
    expect(deriveXp(events, aliases)).toBe(100);
    expect(deriveXp(events, NO_ALIASES)).toBe(150);
  });

  it("earns nothing for failing rounds", () => {
    expect(deriveXp([ev.graded(BOSS, SCENARIO, false)], NO_ALIASES)).toBe(0);
  });
});

describe("applied mastery", () => {
  it("makes the boss and the nodes of its track studied before the pass applied", () => {
    const events = [
      ev.read("intro"),
      ev.read("map"),
      ev.read("elsewhere"),
      ev.graded(BOSS, SCENARIO, true),
      ev.read("deep"),
    ];
    const states = mastery(events, { tracks });
    expect(Object.fromEntries(states)).toEqual({
      intro: "applied",
      map: "applied",
      [BOSS]: "applied",
      elsewhere: "studied",
      deep: "studied",
    });
  });

  it("applies a node first read after one pass at the next passing round", () => {
    const events = [
      ev.read("intro"),
      ev.graded(BOSS, SCENARIO, true),
      ev.read("deep"),
      ev.graded(BOSS, SCENARIO, true, { submissionId: 2 }),
    ];
    expect(mastery(events, { tracks }).get("deep")).toBe("applied");
  });

  it("ignores failing grades and other rigs", () => {
    const events = [
      ev.read("intro"),
      ev.graded(BOSS, SCENARIO, false),
      ev.graded(BOSS, SCENARIO, true, { rigUuid: OTHER_RIG }),
    ];
    const states = mastery(events, { tracks });
    expect(states.get("intro")).toBe("studied");
    expect(states.has(BOSS)).toBe(false);
  });

  it("outranks retained", () => {
    const states = deriveMastery({
      rigUuid: RIG,
      events: [ev.read("intro"), ev.graded(BOSS, SCENARIO, true)],
      reviewStates: [
        { itemId: "a", nodeId: "intro", stability: 50 },
        { itemId: "b", nodeId: "intro", stability: 50 },
      ],
      aliases: NO_ALIASES,
      tracks,
    });
    expect(states.get("intro")).toBe("applied");
  });

  it("without tracks, applies only the boss node", () => {
    const states = mastery([ev.read("intro"), ev.graded(BOSS, SCENARIO, true)]);
    expect(states.get(BOSS)).toBe("applied");
    expect(states.get("intro")).toBe("studied");
  });

  it("resolves a renamed boss and keeps the pass of a retired scenario", () => {
    const aliases = aliasesFrom([
      { rigUuid: RIG, entity: "node", aliasId: "old-boss", canonicalId: BOSS },
    ]);
    // The scenario id is not in any map: a retired scenario's pass still counts.
    const states = mastery([ev.read("intro"), ev.graded("old-boss", "sc-retired", true)], {
      tracks,
      aliases,
    });
    expect(states.get(BOSS)).toBe("applied");
    expect(states.get("intro")).toBe("applied");
  });
});
