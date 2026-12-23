import { applyPlanEdits, type PlanEdit, type Rig } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { courseFiles, webRecord } from "../../../contract/test/helpers/course.js";
import { check, errorsOf } from "../../../contract/test/helpers/rig-files.js";
import { planWrites } from "../../src/plan/write-plan.js";

const CURRICULUM = `# The outline of the course
status: proposed   # not yet

tracks:
  # Start here.
  - id: roots
    title: "Roots and soil"
    nodes:
      - { id: roots-overview, title: Roots at a glance, role: overview }
      # Soil comes first.
      - id: soil
        title: Soil
      - id: water
        title: 'Water'   # keep the quotes
        requires: [soil]
      - id: seeds
        title: Seeds
        requires:
          - water   # wet soil
          - soil
      - { id: roots-boss, title: Roots review, role: boss }

  - id: stems
    title: Stems
    nodes:
      - { id: stems-overview, title: Stems at a glance, role: overview }
      - { id: shoots, title: Shoots, requires: [seeds] }
      - { id: stems-boss, title: Stems review, role: boss }
`;

const MANIFEST = `contract: ^1.3.0   # the format
uuid: 0b3f8e4c-5d6a-4b7c-8d9e-0f1a2b3c4d5e
id: garden
title: A small garden
license: CC-BY-4.0
citations: optional
learner:
  persona: >-
    A curious beginner who
    likes to dig.
levels:
  - { label: Overview, guidance: Say it plainly., wordBudget: 500 }
  - { label: Practice, guidance: Say it plainly., wordBudget: 500 }
mentor: { name: Rowan, voice: Patient. }
boss: { flavor: Plan a bed. }
sourcePolicy:
  web:
    domains:
      - example.org   # the main one
      - lab.example.org
startPages: [ "https://example.org/a", "https://lab.example.org/a" ]
phases:
  # First everything once.
  - id: l0-all
    title: First look
    op: author
    args: { level: L0 }
  - id: l1-all
    title: More depth
    op: author
    args: { level: L1 }
  - id: practice   # the hard part
    title: Challenges
    op: assess
    args: { what: scenarios, level: L1 }
`;

const FILES = {
  "rig.yaml": MANIFEST,
  "curriculum.yaml": CURRICULUM,
  "nodes/water/notes/idea.txt": "keep?",
};

/** Applies edits to files in memory; returns the writes and the files after them. */
async function write(edits: readonly PlanEdit[], files: Record<string, string> = FILES) {
  const { result } = await check(files);
  expect(errorsOf(result.diagnostics)).toEqual([]);
  const rig = result.rig as Rig;
  const { problems, next } = applyPlanEdits(rig, edits);
  expect(problems).toEqual([]);
  const writes = await planWrites(rig, next as Rig, async (path) => files[path]);
  const after = Object.fromEntries(
    Object.entries({ ...files, ...writes }).filter((entry): entry is [string, string] => {
      return entry[1] !== null;
    }),
  );
  const again = await check(after);
  expect(errorsOf(again.result.diagnostics)).toEqual([]);
  // What was written is what the pure step promised.
  expect(again.result.rig?.manifest).toEqual(next?.manifest);
  expect(again.result.rig?.curriculum).toEqual(next?.curriculum);
  expect(again.result.rig?.research?.avoid ?? []).toEqual(next?.research?.avoid ?? []);
  return { writes, after };
}

describe("planWrites", () => {
  it("removes a topic: its files go, comments and other bytes stay", async () => {
    const { writes } = await write([{ type: "remove-topic", topic: "water" }]);
    expect(Object.keys(writes).sort()).toEqual(["curriculum.yaml", "nodes/water/notes/idea.txt"]);
    expect(writes["nodes/water/notes/idea.txt"]).toBeNull();
    const text = writes["curriculum.yaml"] as string;
    // Comments, quotes and key order stay; only the padding of inline maps is normalized.
    const plain = (yaml: string) => yaml.replace(/\{ /g, "{").replace(/ \}/g, "}");
    expect(text).toBe(
      plain(CURRICULUM)
        .replace(/ {6}- id: water\n[^\n]*\n[^\n]*\n/, "")
        .replace("          - water   # wet soil\n", "")
        .replace("proposed   #", "proposed #"),
    );
  });

  it("orders topics and chapters with their comments; blank lines keep their place", async () => {
    const { writes } = await write([
      {
        type: "order-topics",
        chapter: "roots",
        topics: ["roots-overview", "water", "soil", "seeds", "roots-boss"],
      },
      { type: "order-chapters", chapters: ["stems", "roots"] },
    ]);
    const text = writes["curriculum.yaml"] as string;
    expect(Object.keys(writes)).toEqual(["curriculum.yaml"]);
    expect(text).toContain("      # Soil comes first.\n      - id: soil\n");
    expect(text).toContain("title: 'Water' # keep the quotes");
    expect(text.indexOf("id: stems\n")).toBeLessThan(text.indexOf("id: roots\n"));
    expect(text).toMatch(/role: boss\}\n\n(?: {2}#[^\n]*\n)? {2}- id: roots\n/);
  });

  it("changes parts, sites and starting pages in rig.yaml, and nothing else in it", async () => {
    const { writes } = await write([
      { type: "drop-depth", chapter: "roots", level: "L1" },
      { type: "block-site", site: "lab.example.org" },
    ]);
    const text = writes["rig.yaml"] as string;
    expect(text).toContain("contract: ^1.3.0 # the format");
    expect(text).toContain("persona: >-\n    A curious beginner who likes to dig.\n");
    expect(text).toContain("domains:\n      - example.org # the main one\nstartPages:");
    expect(text).toContain('startPages: ["https://example.org/a"]');
    expect(text).toContain("  # First everything once.\n  - id: l0-all");
    expect(text).toContain("args: {level: L1, tracks: [stems]}");
    expect(text).toContain("  - id: practice # the hard part\n");
    expect(text).toContain("args: {level: L0, what: scenarios, tracks: [roots]}");
    expect(writes["research.yaml"]).toBe("avoid:\n  - lab.example.org\n");
  });

  it("changes only the range byte for byte when nothing else in rig.yaml changes", async () => {
    const files = { ...FILES, "rig.yaml": MANIFEST.replace("^1.3.0", "^1.1.0") };
    const { writes } = await write([{ type: "block-site", site: "example.com" }], files);
    expect(writes["rig.yaml"]).toBe(MANIFEST);
  });

  it("edits the research notes and keeps the rest of them", async () => {
    const research = "# mine\nquestions:\n  - Why?\navoid:\n  - a.example.org   # ads\n";
    const files = { ...FILES, "research.yaml": research };
    const blocked = await write([{ type: "block-site", site: "b.example.org" }], files);
    expect(blocked.writes["research.yaml"]).toBe(
      "# mine\nquestions:\n  - Why?\navoid:\n  - a.example.org # ads\n  - b.example.org\n",
    );
    const allowed = await write([{ type: "allow-site", site: "a.example.org" }], files);
    expect(allowed.writes["research.yaml"]).toBe("# mine\nquestions:\n  - Why?\n");
  });

  it("removes unused records and planned pages from sources.yaml", async () => {
    const files = {
      ...FILES,
      ...Object.fromEntries(
        Object.entries(
          courseFiles({
            planned: { soil: ["https://lab.example.org/a", "https://example.org/a"] },
          }),
        ).filter(([path]) => path === "nodes/soil/sources.yaml"),
      ),
    } as Record<string, string>;
    const sources = JSON.parse(files["nodes/soil/sources.yaml"] as string);
    sources.records = [
      webRecord("s1", "https://lab.example.org/b"),
      webRecord("s2", "https://example.org/b"),
    ];
    files["nodes/soil/sources.yaml"] = JSON.stringify(sources);
    const { after } = await write([{ type: "block-site", site: "lab.example.org" }], files);
    const text = after["nodes/soil/sources.yaml"] as string;
    expect(text).not.toContain("lab.example.org");
    expect(text).toContain("https://example.org/a");
    expect(text).toContain("https://example.org/b");
  });

  it("keeps Windows line endings and a byte order mark", async () => {
    const files = { ...FILES, "curriculum.yaml": `\uFEFF${CURRICULUM.replaceAll("\n", "\r\n")}` };
    const { writes } = await write([{ type: "remove-topic", topic: "soil" }], files);
    const text = writes["curriculum.yaml"] as string;
    expect(text.startsWith("\uFEFF#")).toBe(true);
    expect(text.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });

  it("writes nothing when nothing changes", async () => {
    const { writes } = await write([{ type: "order-chapters", chapters: ["roots", "stems"] }]);
    expect(writes).toEqual({});
  });
});
