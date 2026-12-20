import type {
  LayerResponse,
  NodeDetail,
  Profile,
  ProgressSummary,
  QuestionDraw,
  RigDetail,
  RigMastery,
  RigSummary,
  Settings,
  Today,
} from "@learn-rig/contract";
import { vi } from "vitest";

export const rig: RigSummary = {
  uuid: "00000000-0000-4000-8000-000000000001",
  id: "sample-topics",
  title: "Sample topics",
  path: null,
  availability: "available",
  discoveredVia: "registered",
  curriculumStatus: "approved",
  hasPendingChangeSet: false,
  contractVersion: null,
  indexedAt: null,
};

export const settings: Settings = {
  theme: "system",
  calmMode: false,
  rigs: {},
  dayStartsAtHour: 4,
  lessonMode: "scroll",
};

const levels = [
  { id: "L0", label: "Start" },
  { id: "L1", label: "Explore" },
];
const total = { expected: 1, written: 0, reviewed: 0 };
export const detail: Extract<RigDetail, { availability: "available" }> = {
  ...rig,
  availability: "available",
  manifest: {
    title: rig.title,
    goal: "Understand the basics.",
    levels,
    bridges: [],
    citations: "optional",
    mentor: { name: "Guide", voice: "plain" },
    boss: { flavor: "review" },
  },
  curriculum: {
    status: "approved",
    pendingChanges: [],
    tracks: [
      {
        id: "track-one",
        title: "First track",
        retired: false,
        nodes: [
          {
            id: "first-topic",
            title: "First topic",
            summary: "An introduction",
            role: "concept",
            requires: [],
            retired: false,
          },
          {
            id: "retired-topic",
            title: "Retired topic",
            role: "concept",
            requires: [],
            retired: true,
          },
        ],
      },
    ],
  },
  coverage: {
    levels,
    bridges: [],
    citations: "optional",
    curriculumStatus: "approved",
    tracks: [
      {
        id: "track-one",
        title: "First track",
        nodes: [
          {
            id: "first-topic",
            title: "First topic",
            role: "concept",
            levels: { L0: "draft", L1: "none" },
            bridges: {},
            followUps: {},
            bridgeQuestions: {},
            uncitedBeats: 0,
          },
        ],
      },
    ],
    totals: {
      levels: { L0: total, L1: total },
      bridges: {},
      drafts: 1,
      cards: { rows: 0, carded: 0, rowsWithoutId: 0 },
      scenarios: { bosses: 0, withEnough: 0 },
      uncitedBeats: 0,
    },
  },
  problems: { errors: 0, warnings: 0, sample: [] },
  phases: [
    {
      id: "phase-one",
      title: "First phase",
      op: "author",
      args: {},
      state: "partial",
      done: 1,
      total: 2,
      waiting: 0,
    },
  ],
};

const hash = `sha256:${"a".repeat(64)}`;
export const node: NodeDetail = {
  id: "first-topic",
  title: "First topic",
  summary: "An introduction",
  role: "concept",
  requires: [],
  retired: false,
  canonicalId: "first-topic",
  requestedId: "first-topic",
  tags: [],
  aliases: [],
  formerly: [],
  track: { id: "track-one", title: "First track" },
  prerequisites: [],
  unlocks: [],
  layers: [{ level: 0, levelId: "L0", status: "draft", contentHash: hash, wordCount: 10 }],
  bridges: [],
  practice: { follow_up: 0, flashcard: 0, scenario: 0 },
};

function paragraph(value: string) {
  return {
    kind: "prose" as const,
    node: { type: "paragraph", children: [{ type: "text", value }] },
  };
}

export const layer: LayerResponse = {
  meta: null,
  contentHash: hash,
  problems: [],
  bridge: null,
  body: {
    hunches: [{ prompt: [paragraph("What happens next?")], reveal: [paragraph("The answer")] }],
    beats: [
      { id: "opening", blocks: [paragraph("The opening beat")], cite: ["reference"] },
      { id: "closing", blocks: [paragraph("The closing beat")], cite: [] },
    ],
    cheatsheets: [{ rows: [{ term: "Key term", text: "A reminder", cite: ["reference"] }] }],
    outline: [],
    links: [],
    kindsUsed: {},
    wordCount: 10,
  },
  sources: [
    {
      id: "reference",
      via: { type: "web", tool: "read" },
      url: "https://example.org/chapter",
      fetchedAt: "2026-12-15T00:00:00Z",
    },
  ],
};

export const summary: ProgressSummary = {
  xp: 0,
  level: 1,
  levelStartXp: 0,
  nextLevelXp: 100,
  streak: {
    freezes: { held: 0, max: 2 },
    covered: [],
    days: 0,
    best: 0,
    todayDone: false,
    atRisk: false,
  },
};
export const today: Today = {
  localDay: "2026-12-16",
  summary,
  quests: [],
  run: { cards: 0, minutes: 0 },
  due: { total: 0, newFlashcards: 0, byRig: [] },
  unavailable: 0,
  suggestions: [],
};
export const profile: Profile = { summary, rigs: [], recentBests: [] };
export const mastery: RigMastery = {
  revealed: {},
  tiers: {},
  tierCounts: { none: 0, bronze: 0, silver: 0, gold: 0, foil: 0 },
  nodes: {},
  counts: { unseen: 0, studied: 0, checked: 0, retained: 0, applied: 0 },
};
export const emptyDraw: QuestionDraw = {
  items: [],
  poolSize: 0,
  unansweredCount: 0,
  answeredCount: 0,
  flaggedCount: 0,
  personalBest: null,
  replayable: false,
};

/** Answers for the progress routes every page touches (header, map, questions). */
export function progressDefaults(url: URL, init?: RequestInit): Response | undefined {
  const path = url.pathname;
  if (path === "/api/today") return Response.json(today);
  if (path === "/api/profile") return Response.json(profile);
  if (path.endsWith("/mastery")) return Response.json(mastery);
  if (path.endsWith("/questions") && (init?.method ?? "GET") === "GET")
    return Response.json(emptyDraw);
  if (path.endsWith("/read") && init?.method === "POST") return Response.json({ recorded: true });
  return undefined;
}

export function fakeApi(
  handler: (url: URL, init: RequestInit) => Response | Promise<Response>,
  { progress = true }: { progress?: boolean } = {},
) {
  sessionStorage.setItem("learn-rig.session-token", "test");
  const fetcher = vi.fn((url: URL, init: RequestInit) =>
    Promise.resolve((progress && progressDefaults(url, init)) || handler(url, init)),
  );
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
