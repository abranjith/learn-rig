import {
  CURRICULUM_FILE,
  changeSchema,
  changeSetSchema,
  curriculumSchema,
  KIND_REGISTRY,
  type Kind,
  levelIdSchema,
  MAX_LEVELS,
  manifestSchema,
  PROPOSAL_SECTIONS,
  proposalFrontMatterSchema,
  RIG_MANIFEST_FILE,
} from "@learn-rig/contract";
import { z } from "zod";

/**
 * The format reference staged for the Designer (`reference/format.md` and `reference/kinds.md`,
 * FEAT-005). Generated from the contract's Zod schemas and the kind registry on every run, so it
 * never drifts from what the gates check. Pure.
 */

/** Staging-relative paths of the reference files. */
export const REFERENCE_FORMAT_FILE = "reference/format.md";
export const REFERENCE_KINDS_FILE = "reference/kinds.md";

export function schemaBlock(schema: z.ZodType): string {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  return ["```json", JSON.stringify(json, null, 2), "```"].join("\n");
}

/** The first sentence of a kind's guidance: its one-line purpose. */
export function purposeOf(guidance: string): string {
  const match = /^(.+?[.!?])(?:\s|$)/s.exec(guidance.trim());
  return (match?.[1] ?? guidance).replace(/\s+/g, " ").trim();
}

/** `reference/format.md`: the manifest, curriculum and proposal formats, with short rules. */
export function formatReference(): string {
  return [
    "# Rig format reference",
    "",
    "Generated from the rig contract for this run. The runner checks every file you write",
    "against these schemas; errors come back to you for another attempt.",
    "",
    `## ${RIG_MANIFEST_FILE}`,
    "",
    "Rules:",
    "",
    "- The runner owns `contract`, `uuid`, `id`, `license`, `citations`, `learner.goal`,",
    "  `learner.prior`, `learner.time`, `bridges`, `sourcePolicy`, `startPages` and `ops`. They are",
    "  already filled in the staged file; keep them as they are (any change is overwritten).",
    "- You write `title`, `description`, `learner.persona`, `levels`, `mentor`, `boss`, `accent`",
    "  (optional), `kinds` and `phases`.",
    `- \`levels\`: 2 to ${MAX_LEVELS} levels (L0 first). Word budgets never decrease with depth.`,
    "- `phases`: the first phase is `{ op: author, args: { level: L0 } }` covering every track.",
    "- `kinds`: declare only non-core kinds the rig will use, each with a range such as `^1.0.0`.",
    "",
    schemaBlock(manifestSchema),
    "",
    `## ${CURRICULUM_FILE}`,
    "",
    "Rules:",
    "",
    "- `status: proposed`. Write no `pendingChangeSet`, `retired` or `formerly`: a proposal has no",
    "  history.",
    "- Tracks are in learning order. Each track's first node has `role: overview` and its last",
    "  `role: boss`; every concept node in between has a `summary`.",
    "- `requires` names nodes that should come first. Ids are lowercase words joined by `-`;",
    "  they are suggestions, and the runner may change them (references follow).",
    "",
    schemaBlock(curriculumSchema),
    "",
    "## change-set.yaml (`rig revise` on an approved topic list)",
    "",
    "An approved topic list is never edited directly: describe the changes in",
    "`change-set.yaml` as `changes: [...]`. The runner adds the learner's note and stores it as",
    "the curriculum's `pendingChangeSet`; it takes effect when the learner runs `rig approve`.",
    "",
    "Rules:",
    "",
    "- Changes apply in order; a change may name ids added or renamed by earlier changes.",
    "- `add`: a new node in `track`, after `after` (default: just before the track's boss).",
    "- `rename` (nodes only): prefer it over retire + add when a topic only gets a new name.",
    "- `retire`: never delete a topic; retire it, and change the `requires` of every node that",
    "  needs it (a `requires` change) in the same set.",
    "- `move`: to another track, placed like `add`. `reorder`: list every active node of the",
    "  track exactly once. `requires`: replaces a node's prerequisites.",
    ...UPDATE_RULES,
    "",
    schemaBlock(agentChangesSchema),
    "",
    "## proposals/<id>.md",
    "",
    "Only when no registered kind (see kinds.md) can carry an exercise the rig needs. Front",
    "matter, then a body with these level-2 headings:",
    "",
    ...PROPOSAL_SECTIONS.map((section) => `- \`## ${section}\``),
    "",
    schemaBlock(proposalFrontMatterSchema),
    "",
  ].join("\n");
}

/** What the agent writes in `change-set.yaml`; learn-rig adds parts, sources and sites. */
const agentChangesSchema = z.strictObject({
  changes: z
    .array(z.union(changeSchema.options.filter(({ shape }) => shape.type.value !== "add-phase")))
    .optional(),
  depths: z.array(z.strictObject({ chapter: z.string(), depth: levelIdSchema })).optional(),
  leftOut: changeSetSchema.shape.leftOut,
});

const UPDATE_RULES = [
  "- `add-track`: a new chapter with all its topics, after `afterTrack` (default: last). Its first",
  "  topic has `role: overview` and its last `role: boss`; every other one has a `summary`.",
  "- `depths`: chapters to go deeper in, each with a `chapter` and a `depth` such as `L1`.",
  "  learn-rig then plans the lessons itself. Never write `add-phase`, `sources` or `sites`.",
  "- `leftOut`: what you leave out on purpose, each with a `title` and a `why`. Optional.",
];

/** `reference/format.md` for a run that only sees the course's outline. */
export function changeSetReference(): Record<string, string> {
  return {
    [REFERENCE_FORMAT_FILE]: [
      "# Change set reference",
      "",
      "Generated from the rig contract for this run. learn-rig checks `change-set.yaml` against this",
      "schema; errors come back to you for another attempt.",
      "",
      "Rules:",
      "",
      "- Name what the course has by its short id from `outline.yaml`, such as `c1` or `t4`. For",
      "  something new, suggest an id: lowercase words joined by `-`, made from its title.",
      "- Changes apply in order, and a change may name what an earlier one adds. Give at least one",
      "  entry in `changes` or `depths`.",
      "- `add`: a new topic in `track`, after `after` (default: just before the chapter's last one).",
      "- `rename` (topics only): `newId` is a new id you suggest. Prefer it over `retire` and `add`",
      "  when a topic only gets a new name.",
      "- `retire`: a topic or chapter that leaves the course. Never delete one another way.",
      "- `move`: to another chapter, placed like `add`. `reorder`: list every topic of the chapter",
      "  exactly once. `requires`: replaces the topics that come before one.",
      ...UPDATE_RULES,
      "",
      schemaBlock(agentChangesSchema),
      "",
    ].join("\n"),
  };
}

/** `reference/kinds.md`: every registered kind, its category and one-line purpose. */
export function kindsReference(kinds: Iterable<Kind> = KIND_REGISTRY.values()): string {
  const lines = [
    "# Registered kinds",
    "",
    "Core kinds need no declaration. Declare a non-core kind in `rig.yaml` `kinds` with a range",
    "of its version before the rig uses it.",
    "",
    "| Kind | Category | Core | Version | Purpose |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const kind of kinds) {
    const purpose = purposeOf(kind.guidance).replaceAll("|", "\\|");
    lines.push(
      `| ${kind.id} | ${kind.category} | ${kind.core ? "yes" : "no"} | ${kind.version} | ${purpose} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

/** Both reference files, keyed by staging path. */
export function designerReference(): Record<string, string> {
  return {
    [REFERENCE_FORMAT_FILE]: formatReference(),
    [REFERENCE_KINDS_FILE]: kindsReference(),
  };
}
