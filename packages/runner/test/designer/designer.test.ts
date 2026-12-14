import {
  createMemoryReader,
  KIND_REGISTRY,
  loadRig,
  newArgsSchema,
  type Rig,
} from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { designerGates } from "../../src/designer/gates.js";
import { notesLines, parseDesignerNotes } from "../../src/designer/notes.js";
import {
  bridgeFromCompare,
  citationModeFor,
  contractRangeFor,
  imposeOwnedFields,
  normalizeProposedCurriculum,
  ownedFieldsForNew,
  ownedFieldsFromHead,
} from "../../src/designer/owned-fields.js";
import {
  designerReference,
  formatReference,
  kindsReference,
  purposeOf,
} from "../../src/designer/reference.js";
import {
  GITIGNORE_TEXT,
  licenseText,
  licenseUrl,
  readmeText,
} from "../../src/designer/root-files.js";
import { manifestSkeleton } from "../../src/ops/new.js";

const UUID = "0b3f8e4c-5d6a-4b7c-8d9e-0f1a2b3c4d5e";
const DIR = process.platform === "win32" ? "C:\\rigs\\knots" : "/rigs/knots";

const args = (extra: Record<string, unknown> = {}) =>
  newArgsSchema.parse({ id: "knots", topic: "Tying sailing knots", dir: DIR, ...extra });

/** A Designer's `rig.yaml`: the skeleton plus the agent-owned fields. */
export const AGENT_PROFILE = [
  "title: Knots for beginners",
  "description: The knots every beginner needs, and when to use each.",
  "levels:",
  "  - label: Overview",
  "    guidance: The core idea in plain words.",
  "    wordBudget: 250",
  "  - label: Practice",
  "    guidance: Step by step, with the common mistakes.",
  "    wordBudget: 600",
  "mentor:",
  "  name: Rowan",
  "  voice: Patient and brief.",
  "boss:",
  "  flavor: Tie each knot from memory.",
  "phases:",
  "  - id: l0-all",
  "    title: Overview of every topic",
  "    op: author",
  "    args: { level: L0 }",
  "",
].join("\n");

const CURRICULUM = [
  "status: proposed",
  "tracks:",
  "  - id: basics",
  "    title: Basics",
  "    nodes:",
  "      - id: basics-overview",
  "        title: Basics at a glance",
  "        role: overview",
  "      - id: overhand",
  "        title: The overhand knot",
  "        summary: The simplest stopper knot.",
  "      - id: basics-boss",
  "        title: Basics review",
  "        role: boss",
  "",
].join("\n");

function withPersona(skeleton: string): string {
  return skeleton.includes("learner:")
    ? skeleton.replace("learner:\n", "learner:\n  persona: A curious beginner.\n")
    : `${skeleton}learner:\n  persona: A curious beginner.\n`;
}

async function rigOf(manifest: string, curriculum = CURRICULUM): Promise<Rig> {
  const loaded = await loadRig(
    createMemoryReader({ "rig.yaml": manifest, "curriculum.yaml": curriculum }),
  );
  if (loaded.rig === undefined) {
    throw new Error(JSON.stringify(loaded.diagnostics));
  }
  return loaded.rig;
}

const validManifest = () =>
  `${withPersona(manifestSkeleton(ownedFieldsForNew(args(), UUID)))}${AGENT_PROFILE}`;

describe("runner-owned fields", () => {
  it("come from the interview: policy, citations, learner answers, bridge, license", () => {
    const owned = ownedFieldsForNew(
      args({
        goal: "Sail a small boat",
        time: "Weekends",
        compare: { familiar: "Tying shoelaces" },
        sources: { local: ["notes"], web: { domains: ["example.org"], search: true } },
      }),
      UUID,
    );
    expect(owned).toMatchObject({
      contract: "^1.0.0",
      uuid: UUID,
      id: "knots",
      license: "CC-BY-4.0",
      citations: "required",
      learner: { goal: "Sail a small boat", time: "Weekends" },
      bridges: [{ id: "tying-shoelaces", label: "Tying shoelaces", familiar: "Tying shoelaces" }],
      sourcePolicy: { mcp: [], local: ["notes"], web: { domains: ["example.org"], search: true } },
      ops: {},
    });
    expect(owned.learner).not.toHaveProperty("prior");
  });

  it("citations are optional only when the policy names no source at all", () => {
    const none = { mcp: [], local: [], web: { domains: [], search: true } };
    expect(citationModeFor(none)).toBe("optional");
    expect(citationModeFor({ ...none, mcp: ["m"] })).toBe("required");
    expect(citationModeFor({ ...none, web: { domains: ["a.org"], search: false } })).toBe(
      "required",
    );
  });

  it("the contract range covers starting pages only when they are set", () => {
    expect(contractRangeFor({})).toBe("^1.0.0");
    expect(contractRangeFor({ startPages: [] })).toBe("^1.0.0");
    expect(contractRangeFor({ startPages: ["https://a.org/"] })).toBe("^1.1.0");
  });

  it("a bridge takes the given id and label, or derives them", () => {
    expect(bridgeFromCompare({ familiar: "x", id: "my-id", label: "Mine" })).toEqual({
      id: "my-id",
      label: "Mine",
      familiar: "x",
    });
    const long = "a".repeat(100);
    const derived = bridgeFromCompare({ familiar: long });
    expect(derived.label).toHaveLength(64);
    expect(derived.label.endsWith("…")).toBe(true);
    expect(derived.id.length).toBeLessThanOrEqual(120);
  });

  it("the agent's values for owned fields are overwritten; its own fields and comments stay", async () => {
    const owned = ownedFieldsForNew(args({ goal: "Sail" }), UUID);
    const agent = [
      "# my comment",
      "contract: ^1.0.0",
      "uuid: 11111111-1111-4111-8111-111111111111",
      "id: other",
      "license: MIT",
      "citations: optional",
      "title: Kept",
      "learner:",
      "  persona: Kept persona.",
      "  goal: Something else",
      "  prior: Invented",
      "bridges:",
      "  - { id: sneaky, label: Sneaky, familiar: x }",
      "sourcePolicy:",
      "  web: { domains: [evil.example], search: true }",
      "ops:",
      "  author: { maxBudgetUsd: 100 }",
      "",
    ].join("\n");
    const edit = imposeOwnedFields(agent, owned);
    const out = parse(edit.text) as Record<string, unknown>;
    expect(out).toMatchObject({
      uuid: UUID,
      id: "knots",
      license: "CC-BY-4.0",
      citations: "optional",
      title: "Kept",
      learner: { persona: "Kept persona.", goal: "Sail" },
      sourcePolicy: { mcp: [], local: [], web: { domains: [], search: false } },
    });
    expect(out).not.toHaveProperty("bridges");
    expect(out).not.toHaveProperty("ops");
    expect(out.learner as object).not.toHaveProperty("prior");
    expect(edit.text.startsWith("# my comment\n")).toBe(true);
    expect(edit.overwritten).toEqual(
      expect.arrayContaining([
        "uuid",
        "id",
        "license",
        "learner.goal",
        "learner.prior",
        "bridges",
        "sourcePolicy",
        "ops",
      ]),
    );
    expect(edit.overwritten).not.toContain("contract");
  });

  it("an untouched skeleton is returned byte for byte", () => {
    const owned = ownedFieldsForNew(args({ goal: "Sail", compare: { familiar: "Laces" } }), UUID);
    const skeleton = manifestSkeleton(owned);
    expect(imposeOwnedFields(skeleton, owned)).toEqual({ text: skeleton, overwritten: [] });
  });

  it("a learner that is not a mapping is replaced; unparseable text is left alone", () => {
    const owned = ownedFieldsForNew(args({ goal: "Sail" }), UUID);
    const edit = imposeOwnedFields("title: x\nlearner: just text\n", owned);
    expect((parse(edit.text) as { learner: unknown }).learner).toEqual({ goal: "Sail" });
    expect(imposeOwnedFields("a: [\n", owned)).toEqual({ text: "a: [\n", overwritten: [] });
    expect(imposeOwnedFields("- a list\n", owned).text).toBe("- a list\n");
  });

  it("ownedFieldsFromHead keeps every owned value of a committed rig", async () => {
    const rig = await rigOf(validManifest());
    const owned = ownedFieldsFromHead(rig.manifest);
    expect(owned).toMatchObject({ uuid: UUID, id: "knots", citations: "optional" });
    expect(imposeOwnedFields(validManifest(), owned).overwritten).toEqual([]);
  });
});

describe("normalizeProposedCurriculum", () => {
  it("forces `proposed` and strips the change set, `retired` and `formerly`", () => {
    const text = CURRICULUM.replace("status: proposed", "status: approved")
      .replace("    title: Basics\n", "    title: Basics\n    retired: false\n")
      .replace(
        "        summary: The simplest stopper knot.\n",
        "        summary: The simplest stopper knot.\n        retired: true\n        formerly: [old]\n",
      )
      .concat("pendingChangeSet:\n  note: x\n  changes:\n    - { type: retire, id: overhand }\n");
    const edit = normalizeProposedCurriculum(text);
    const out = parse(edit.text) as {
      status: string;
      tracks: { retired?: boolean; nodes: Record<string, unknown>[] }[];
    };
    expect(out.status).toBe("proposed");
    expect(out).not.toHaveProperty("pendingChangeSet");
    expect(out.tracks[0]).not.toHaveProperty("retired");
    expect(out.tracks[0]?.nodes[1]).not.toHaveProperty("retired");
    expect(out.tracks[0]?.nodes[1]).not.toHaveProperty("formerly");
    expect(edit.overwritten).toEqual([
      "status",
      "pendingChangeSet",
      "tracks[0].retired",
      "tracks[0].nodes[1].retired",
      "tracks[0].nodes[1].formerly",
    ]);
  });

  it("leaves a clean proposal byte for byte, and adds a missing status", () => {
    expect(normalizeProposedCurriculum(CURRICULUM)).toEqual({ text: CURRICULUM, overwritten: [] });
    const missing = CURRICULUM.replace("status: proposed\n", "");
    const added = normalizeProposedCurriculum(missing);
    expect(added.text.startsWith("status: proposed\n")).toBe(true);
    expect(added.overwritten).toEqual([]);
    expect(normalizeProposedCurriculum("x: [\n").text).toBe("x: [\n");
  });
});

describe("designerGates", () => {
  it("a well-shaped proposal passes", async () => {
    expect(designerGates(await rigOf(validManifest()))).toEqual([]);
  });

  it("flags an overview that is not first and a boss that is not last", async () => {
    const overview =
      "      - id: basics-overview\n        title: Basics at a glance\n        role: overview\n";
    // overhand, boss, overview: neither the first nor the last node is in its place.
    const swapped = `${CURRICULUM.replace(overview, "")}${overview}`;
    const rig = await rigOf(validManifest(), swapped);
    const codes = designerGates(rig).map((d) => [d.code, d.field]);
    expect(codes).toEqual([
      ["designer.track.order", "tracks[0].nodes[0]"],
      ["designer.track.order", "tracks[0].nodes[2]"],
    ]);
  });

  it("ignores retired nodes and retired tracks", async () => {
    const text = CURRICULUM.replace(
      "        role: boss\n",
      "        role: boss\n      - id: later\n        title: Later\n        summary: s\n        retired: true\n",
    );
    expect(designerGates(await rigOf(validManifest(), text))).toEqual([]);
  });

  it("flags a concept node without a summary", async () => {
    const text = CURRICULUM.replace("        summary: The simplest stopper knot.\n", "");
    const diagnostics = designerGates(await rigOf(validManifest(), text));
    expect(diagnostics.map((d) => d.code)).toEqual(["designer.summary.missing"]);
    expect(diagnostics[0]?.message).toContain("overhand");
  });

  it("flags word budgets that shrink with depth", async () => {
    const manifest = validManifest().replace("wordBudget: 600", "wordBudget: 100");
    const diagnostics = designerGates(await rigOf(manifest));
    expect(diagnostics.map((d) => [d.code, d.field])).toEqual([
      ["designer.levels.budget", "levels[1].wordBudget"],
    ]);
  });

  it("flags a phase plan that does not start with author at L0, or is empty", async () => {
    const wrong = validManifest().replace("args: { level: L0 }", "args: { level: L1 }");
    expect(designerGates(await rigOf(wrong)).map((d) => d.code)).toEqual(["designer.phases.first"]);
    const none = validManifest().replace(/phases:[\s\S]*$/, "");
    expect(designerGates(await rigOf(none)).map((d) => [d.code, d.field])).toEqual([
      ["designer.phases.first", "phases"],
    ]);
  });
});

describe("parseDesignerNotes", () => {
  it("turns suggestions and questions into lines", () => {
    const text = JSON.stringify({
      suggestedDomains: [{ domain: "docs.example.org", why: "the reference" }],
      questions: ["Hands-on or reading?"],
    });
    expect(parseDesignerNotes(text)).toEqual({
      lines: [
        "suggested web domain: docs.example.org (the reference)",
        "question for you: Hands-on or reading?",
      ],
    });
    expect(notesLines({ suggestedDomains: [], questions: [] })).toEqual([]);
  });

  it("a missing or empty file is no notes", () => {
    expect(parseDesignerNotes(undefined)).toEqual({ lines: [] });
    expect(parseDesignerNotes("  \n")).toEqual({ lines: [] });
    expect(parseDesignerNotes("{}")).toEqual({ lines: [] });
  });

  it.each([
    ["not json", "not valid JSON"],
    ['{"questions": "one"}', "does not match its format"],
    ['{"suggestedDomains": [{"domain": "Not A Host", "why": "x"}]}', "suggestedDomains.0.domain"],
  ])("ignores %s with a warning", (text, warning) => {
    const parsed = parseDesignerNotes(text);
    expect(parsed.lines).toEqual([]);
    expect(parsed.warning).toContain(warning);
  });
});

describe("the format reference", () => {
  it("lists every registered kind with its category", () => {
    const kinds = kindsReference();
    for (const kind of KIND_REGISTRY.values()) {
      expect(kinds).toContain(`| ${kind.id} | ${kind.category} |`);
    }
  });

  it("documents the manifest, curriculum and proposal formats from the schemas", () => {
    const format = formatReference();
    expect(format).toContain("## rig.yaml");
    expect(format).toContain("## curriculum.yaml");
    expect(format).toContain('"wordBudget"');
    expect(format).toContain('"pendingChangeSet"');
    expect(format).toContain("`## Why existing kinds fall short`");
    expect(Object.keys(designerReference())).toEqual(["reference/format.md", "reference/kinds.md"]);
  });

  it("purposeOf takes the first sentence", () => {
    expect(purposeOf("One idea. Then more.")).toBe("One idea.");
    expect(purposeOf("No full stop")).toBe("No full stop");
    expect(purposeOf("Uses `a.b` inline. Next.")).toBe("Uses `a.b` inline.");
  });
});

describe("root files", () => {
  it("the license names the id and, for common ones, the canonical page", () => {
    expect(licenseText("CC-BY-4.0")).toContain("https://creativecommons.org/licenses/by/4.0/");
    expect(licenseUrl("CC0-1.0")).toBe("https://creativecommons.org/publicdomain/zero/1.0/");
    expect(licenseText("Proprietary")).toBe(
      "The content of this rig is licensed under Proprietary.\n",
    );
    expect(licenseUrl("toString")).toBeUndefined();
  });

  it("the README has the title, persona, outline, next steps and license", async () => {
    const rig = await rigOf(validManifest());
    const readme = readmeText(rig.manifest, rig.curriculum ?? (undefined as never));
    expect(readme.startsWith("# Knots for beginners\n")).toBe(true);
    expect(readme).toContain("A curious beginner.");
    expect(readme).toContain("The overhand knot (overhand)");
    expect(readme).toContain("rig approve <rig>");
    expect(readme).toContain("licensed under CC-BY-4.0");
  });

  it(".gitignore holds operating-system junk only", () => {
    expect(GITIGNORE_TEXT.split("\n").filter(Boolean)).toEqual([
      ".DS_Store",
      "Thumbs.db",
      "desktop.ini",
    ]);
  });
});
