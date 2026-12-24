// The plan §9 negative catalogue: each row breaks aws-mini in one way and names the diagnostic.
import { describe, expect, it } from "vitest";
import { check, edit, paperRigFiles, type RigFiles, withUpdate } from "./helpers/rig-files.js";

const VPC_L0 = "nodes/vpc-basics/L0.md";
const SUBNETS_L0 = "nodes/subnets-and-routing/L0.md";
const OVERLAY = "nodes/vpc-basics/bridges/azure.md";
const PRACTICE = "nodes/vpc-basics/practice.yaml";

type Mutation = (files: RigFiles) => RigFiles;

const forbidden =
  (key: string, value: string): Mutation =>
  (f) =>
    edit(f, "rig.yaml", "sourcePolicy:\n", `sourcePolicy:\n  ${key}: ${value}\n`);

const CATALOGUE: [string, Mutation, string, string, string][] = [
  [
    "missing layer metadata",
    (f) => edit(f, VPC_L0, /^---[\s\S]*?\n---\n/, ""),
    "layer.meta.missing",
    VPC_L0,
    "(front matter)",
  ],
  [
    "unknown kind",
    (f) => edit(f, VPC_L0, ":::callout{type=tip}", ":::sparkle"),
    "kind.unknown",
    VPC_L0,
    "beat#b1",
  ],
  [
    "over budget",
    (f) => edit(f, "rig.yaml", "wordBudget: 450", "wordBudget: 20"),
    "layer.budget.exceeded",
    VPC_L0,
    "(body)",
  ],
  [
    "source outside policy",
    (f) =>
      edit(
        f,
        "nodes/vpc-basics/sources.yaml",
        "https://docs.aws.amazon.com/vpc/latest/userguide/default-vpc.html",
        "https://example.org/x",
      ),
    "source.policy.domain",
    "nodes/vpc-basics/sources.yaml",
    "records[2].via.url",
  ],
  [
    "broken link",
    (f) =>
      edit(
        f,
        VPC_L0,
        '::::beat{#b1 cite="s1"}\n',
        '::::beat{#b1 cite="s1"}\nSee [this](node:nope).\n\n',
      ),
    "link.broken",
    VPC_L0,
    "link",
  ],
  [
    "overlay for an undeclared bridge",
    (f) => ({ ...f, "nodes/vpc-basics/bridges/gcp.md": f[OVERLAY] ?? "" }),
    "bridge.undeclared",
    "nodes/vpc-basics/bridges/gcp.md",
    "(file)",
  ],
  [
    "analogy without where it breaks",
    (f) => edit(f, SUBNETS_L0, /::breaks\[.*\]\n/, ""),
    "analogy.breaks.missing",
    SUBNETS_L0,
    "analogy.breaks",
  ],
  [
    "layer without a hunch",
    (f) => edit(f, VPC_L0, /::::hunch[\s\S]*?\n::::\n/, ""),
    "layer.hunch.missing",
    VPC_L0,
    "hunch",
  ],
  [
    "layer without a follow-up pool",
    (f) => edit(f, PRACTICE, "    tests: b1\n", "    tests: b1\n    retired: true\n"),
    "layer.followups.missing",
    VPC_L0,
    "followUps",
  ],
  [
    "source policy with a command",
    forbidden("command", "npx docs-server"),
    "sourcePolicy.forbidden",
    "rig.yaml",
    "sourcePolicy.command",
  ],
  [
    "source policy with args",
    forbidden("args", "[--port, '80']"),
    "sourcePolicy.forbidden",
    "rig.yaml",
    "sourcePolicy.args",
  ],
  [
    "source policy with env",
    forbidden("env", "{ TOKEN: x }"),
    "sourcePolicy.forbidden",
    "rig.yaml",
    "sourcePolicy.env",
  ],
  [
    "source policy with a server URL",
    forbidden("url", "https://mcp.example.test"),
    "sourcePolicy.forbidden",
    "rig.yaml",
    "sourcePolicy.url",
  ],
  [
    "source policy with a path",
    forbidden("path", "/home/me/notes"),
    "sourcePolicy.forbidden",
    "rig.yaml",
    "sourcePolicy.path",
  ],
  [
    "uncited beat",
    (f) => edit(f, VPC_L0, '::::beat{#b2 cite="s2"}', "::::beat{#b2}"),
    "citation.missing",
    VPC_L0,
    "beat#b2.cite",
  ],
  [
    "uncited bridge row",
    (f) => edit(f, OVERLAY, ' cite="s1 s5"}\n::map', "}\n::map"),
    "citation.missing",
    OVERLAY,
    "mapping.map#m1.cite",
  ],
  [
    "citation to an unknown source record",
    (f) => edit(f, VPC_L0, '{#b2 cite="s2"}', '{#b2 cite="s9"}'),
    "citation.unknown",
    VPC_L0,
    "beat#b2.cite",
  ],
  [
    "question without a tested beat",
    (f) => edit(f, PRACTICE, "    tests: b2\n    formerly", "    formerly"),
    "practice.followup.fields",
    PRACTICE,
    "items[0]",
  ],
  [
    "duplicate id",
    (f) =>
      edit(f, "curriculum.yaml", "      - id: subnets-and-routing\n", "      - id: vpc-basics\n"),
    "id.duplicate",
    "curriculum.yaml",
    "tracks[0].nodes[2].id",
  ],
  [
    "a former item id still in use later in the file",
    (f) => edit(f, PRACTICE, "[q-vpc-intro-region]", "[q-vpc-intro-region, q-vpc-range]"),
    "id.alias.conflict",
    PRACTICE,
    "items[0].formerly[1]",
  ],
  [
    "two items claiming the same former id",
    (f) =>
      edit(
        f,
        PRACTICE,
        "id: q-vpc-range\n",
        "id: q-vpc-range\n    formerly: [q-vpc-intro-region]\n",
      ),
    "id.alias.conflict",
    PRACTICE,
    "items[1].formerly[0]",
  ],
  [
    "an update in a course that also admits contract 1.3",
    (f) => withUpdate(f, "^1.3.0"),
    "manifest.contract.feature",
    "rig.yaml",
    "contract",
  ],
  [
    "a new chapter after one that doesn't exist",
    (f) => edit(withUpdate(f), "curriculum.yaml", "afterTrack: networking", "afterTrack: storage"),
    "changeSet.ref.unknown",
    "curriculum.yaml",
    "pendingChangeSet.changes[0].afterTrack",
  ],
  [
    "a new part for a chapter that doesn't exist",
    (f) => edit(withUpdate(f), "curriculum.yaml", "[compute, security]", "[compute, storage]"),
    "changeSet.ref.unknown",
    "curriculum.yaml",
    "pendingChangeSet.changes[1].phase.args.tracks[1]",
  ],
  [
    "an update of a proposed outline",
    (f) => edit(withUpdate(f), "curriculum.yaml", "status: approved", "status: proposed"),
    "changeSet.not-approved",
    "curriculum.yaml",
    "pendingChangeSet",
  ],
  [
    "missing uuid",
    (f) => edit(f, "rig.yaml", /^uuid: .*\n/m, ""),
    "schema.invalid",
    "rig.yaml",
    "uuid",
  ],
];

describe("plan §9 negative catalogue", () => {
  it.each(CATALOGUE)("%s → %s", async (_name, mutate, code, file, field) => {
    const { diagnostics } = await check(mutate(await paperRigFiles("aws-mini")));
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toContainEqual(
      expect.objectContaining({ code, file, field: expect.stringContaining(field) }),
    );
  });

  it("covers every row the plan lists", () => {
    expect(CATALOGUE).toHaveLength(26);
  });
});
