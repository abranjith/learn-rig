import { validateRig } from "@learn-rig/contract";
import { beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { assignIds } from "../../src/ids/assign.js";
import { IdReservations } from "../../src/ids/reserve.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";

const files = fixtureFiles("aws-mini");
const PRACTICE = "nodes/vpc-basics/practice.yaml";
let head: Awaited<ReturnType<typeof rigFrom>>;
beforeAll(async () => {
  head = await rigFrom(files);
});

function newItem(id: string, prompt: string, tests = "b1"): string {
  return [
    `  - id: ${id}`,
    "    kind: choice",
    "    role: follow_up",
    "    level: L0",
    `    tests: ${tests}`,
    "    payload:",
    `      prompt: ${prompt}`,
    "      options:",
    "        - { id: a, text: Yes }",
    "        - { id: b, text: No }",
    "      answer: [a]",
    "      explanation: Because.",
    "",
  ].join("\n");
}

const withNew = (...items: string[]) => `${files[PRACTICE]}${items.join("")}`;
const ids = (text: string) => (parse(text) as { items: { id: string }[] }).items.map((i) => i.id);

describe("IdReservations", () => {
  it("seeds every id in the rig, retired ones and formerly aliases", () => {
    const r = IdReservations.fromRig(head);
    expect(r.existed("node", "vpc-basics")).toBe(true);
    expect(r.existed("node", "nat-gateways")).toBe(true);
    expect(r.existed("node", "vpc-intro")).toBe(true);
    expect(r.existed("track", "networking")).toBe(true);
    expect(r.existed("item", "q-vpc-default-old")).toBe(true);
    expect(r.existed("item", "q-vpc-intro-region")).toBe(true);
    expect(r.existed("item", "q-new")).toBe(false);
  });

  it("an empty rig reserves nothing", () => {
    expect(IdReservations.fromRig(undefined).claim("node", "a", "t1")).toBe("a");
  });

  it("a retry of the same task gets the same id; another task gets -2", () => {
    const r = IdReservations.fromRig(head);
    expect(r.claim("item", "q-x", "t1")).toBe("q-x");
    expect(r.claim("item", "q-x", "t1")).toBe("q-x");
    expect(r.claim("item", "q-x", "t2")).toBe("q-x-2");
    expect(r.owner("item", "q-x-2")).toBe("t2");
  });
});

describe("assignIds", () => {
  const run = (
    writes: Record<string, string | null>,
    task = "t1",
    r = IdReservations.fromRig(head),
  ) => assignIds({ writes, message: "m" }, r, task);

  it("a new item with the same id as an existing item gets -2", () => {
    const { output, assignments } = run({ [PRACTICE]: withNew(newItem("q-vpc-range", "New?")) });
    expect(ids(output.writes[PRACTICE] ?? "").at(-1)).toBe("q-vpc-range-2");
    // Existing items are untouched.
    expect(ids(output.writes[PRACTICE] ?? "").slice(0, -1)).toEqual(ids(files[PRACTICE] ?? ""));
    expect(assignments).toEqual([
      { namespace: "item", suggested: "q-vpc-range", assigned: "q-vpc-range-2" },
    ]);
  });

  it("collisions with a retired id or a formerly alias also get -2", () => {
    const { output } = run({
      [PRACTICE]: withNew(
        newItem("q-new", "A"),
        newItem("q-new", "B"),
        newItem("q-vpc-intro-region", "C"),
      ),
    });
    expect(ids(output.writes[PRACTICE] ?? "").slice(-3)).toEqual([
      "q-new",
      "q-new-2",
      "q-vpc-intro-region-2",
    ]);
  });

  it("reports suggested → assigned for new items", () => {
    const { assignments } = run({ [PRACTICE]: withNew(newItem("q-fresh", "A")) });
    expect(assignments).toEqual([{ namespace: "item", suggested: "q-fresh", assigned: "q-fresh" }]);
  });

  it("two tasks in one job suggesting the same id get different ids", () => {
    const r = IdReservations.fromRig(head);
    const other = "nodes/instance-basics/practice.yaml";
    const a = run({ [PRACTICE]: withNew(newItem("q-same", "A")) }, "t1", r);
    const b = run({ [other]: `${files[other]}${newItem("q-same", "B")}` }, "t2", r);
    expect(ids(a.output.writes[PRACTICE] ?? "").at(-1)).toBe("q-same");
    expect(ids(b.output.writes[other] ?? "").at(-1)).toBe("q-same-2");
  });

  it("a retry of the same task produces the same output", () => {
    const r = IdReservations.fromRig(head);
    const writes = { [PRACTICE]: withNew(newItem("q-vpc-range", "A"), newItem("q-x", "B")) };
    expect(run(writes, "t1", r).output).toEqual(run(writes, "t1", r).output);
  });

  it("a duplicate of an active node is renamed but references keep the active node", () => {
    const curriculum = (files["curriculum.yaml"] ?? "").replace(
      "      - id: compute-overview\n",
      "      - id: vpc-basics\n        title: Copy\n      - id: compute-overview\n",
    );
    const { output } = run({ "curriculum.yaml": curriculum, "nodes/vpc-basics/L0.md": "x" });
    const text = output.writes["curriculum.yaml"] ?? "";
    expect(text).toContain("      - id: vpc-basics-2\n        title: Copy");
    expect(text).toContain("      - id: vpc-basics\n        title: Virtual private clouds");
    expect(text).toContain("requires: [vpc-basics]");
    expect(Object.keys(output.writes)).toContain("nodes/vpc-basics/L0.md");
  });

  it("in a new rig, a second definition of a new id gets -2 and references keep the first", () => {
    const curriculum = [
      "status: proposed",
      "tracks:",
      "  - id: t",
      "    title: T",
      "    nodes:",
      "      - { id: a, title: A }",
      "      - { id: a, title: Also A, requires: [a] }",
      "      - { id: b, title: B, requires: [a] }",
      "",
    ].join("\n");
    const result = assignIds(
      { writes: { "curriculum.yaml": curriculum }, message: "m" },
      IdReservations.fromRig(undefined),
      "design",
    );
    const nodes = (
      parse(result.output.writes["curriculum.yaml"] ?? "") as {
        tracks: { nodes: { id: string; requires?: string[] }[] }[];
      }
    ).tracks[0]?.nodes;
    expect(nodes?.map((n) => [n.id, n.requires ?? []])).toEqual([
      ["a", []],
      ["a-2", ["a"]],
      ["b", ["a"]],
    ]);
    expect(result.assignments).toContainEqual({
      namespace: "node",
      suggested: "a",
      assigned: "a-2",
    });
  });

  it("keeps the rest of the file byte-identical", () => {
    const { output } = run({ [PRACTICE]: withNew(newItem("q-vpc-range", "New?")) });
    const text = output.writes[PRACTICE] ?? "";
    expect(text.startsWith(files[PRACTICE] ?? "")).toBe(true);
  });

  it("renames a new node that collides with a retired one, with its requires and paths", () => {
    const curriculum = (files["curriculum.yaml"] ?? "").replace(
      "      - id: compute-boss\n        title: Compute review\n        role: boss\n        requires: [instance-basics]",
      "      - id: nat-gateways\n        title: Managed NAT\n        requires: [instance-basics]\n      - id: compute-boss\n        title: Compute review\n        role: boss\n        requires: [instance-basics, nat-gateways]",
    );
    expect(curriculum).not.toBe(files["curriculum.yaml"]);
    const { output, assignments } = run({
      "curriculum.yaml": curriculum,
      "nodes/nat-gateways/L0.md": "x",
    });
    const text = output.writes["curriculum.yaml"] ?? "";
    expect(text).toContain(
      "      - id: nat-gateways\n        title: NAT gateways\n        retired: true",
    );
    expect(text).toContain("      - id: nat-gateways-2\n        title: Managed NAT");
    expect(text).toContain("requires: [instance-basics, nat-gateways-2]");
    expect(Object.keys(output.writes)).toEqual(["curriculum.yaml", "nodes/nat-gateways-2/L0.md"]);
    expect(assignments).toContainEqual({
      namespace: "node",
      suggested: "nat-gateways",
      assigned: "nat-gateways-2",
    });
  });

  it("renames new tracks and follows renames in a pending change set", () => {
    const curriculum = `${files["curriculum.yaml"]}pendingChangeSet:\n  note: Add a node\n  changes:\n    - type: add\n      track: compute\n      node: { id: vpc-intro, title: Intro, requires: [vpc-basics] }\n    - type: requires\n      id: compute-boss\n      requires: [vpc-intro]\n`;
    const { output } = run({ "curriculum.yaml": curriculum });
    const text = output.writes["curriculum.yaml"] ?? "";
    // vpc-intro is a former id of vpc-basics: never reused.
    expect(text).toContain("node: { id: vpc-intro-2, title: Intro, requires: [vpc-basics] }");
    expect(text).toContain("requires: [vpc-intro-2]");
  });

  describe("a new chapter in a pending set", () => {
    /** aws-mini with a retired chapter `storage`. */
    const retired = (files["curriculum.yaml"] ?? "").replace(
      "  - id: compute\n",
      "  - id: storage\n    title: Storage\n    retired: true\n    nodes:\n      - { id: disks, title: Disks }\n  - id: compute\n",
    );
    const pending = (set: object) => `${retired}pendingChangeSet: ${JSON.stringify(set)}\n`;
    const assign = async (set: object) => {
      const reservations = IdReservations.fromRig(
        await rigFrom(files, { "curriculum.yaml": retired }),
      );
      const { output } = run({ "curriculum.yaml": pending(set) }, "t1", reservations);
      return (parse(output.writes["curriculum.yaml"] ?? "") as { pendingChangeSet: unknown })
        .pendingChangeSet;
    };
    const part = (tracks: string[]) => ({
      type: "add-phase",
      phase: { id: "l1-storage", title: "More", op: "author", args: { level: "L1", tracks } },
    });

    it("a retired chapter's id gets -2, and every reference to the chapter follows", async () => {
      const nodes = [{ id: "storage-overview", title: "O", role: "overview" }];
      const set = (id: string) => ({
        note: "More on storage.",
        changes: [
          { type: "add-track", track: { id, title: "Storage", nodes }, afterTrack: "networking" },
          { type: "add-track", track: { id: "late", title: "Late", nodes: [] }, afterTrack: id },
          { type: "add", track: id, node: { id: "buckets", title: "Buckets" } },
          { type: "move", id: "instance-basics", toTrack: id },
          part(["compute", id]),
        ],
      });
      expect(await assign(set("storage"))).toEqual(set("storage-2"));
    });

    it("a former topic id gets -2, and prerequisites and sources follow", async () => {
      const set = (id: string) => ({
        note: "x",
        changes: [
          {
            type: "add-track",
            track: {
              id: "security",
              title: "Security",
              nodes: [
                { id, title: "Intro" },
                { id: "keys", title: "Keys", requires: [id] },
              ],
            },
          },
          { type: "requires", id: "compute-boss", requires: [id] },
        ],
        sources: [
          { node: id, planned: [{ id: "vpc-intro", title: "vpc-intro" }] },
          { node: "keys", planned: [] },
        ],
      });
      expect(await assign(set("vpc-intro"))).toEqual(set("vpc-intro-2"));
    });

    it("a reference to an active chapter never moves", async () => {
      const set = {
        note: "x",
        changes: [
          { type: "add-track", track: { id: "compute", title: "More compute", nodes: [] } },
          { type: "add", track: "compute", node: { id: "scaling", title: "Scaling" } },
          part(["compute"]),
        ],
      };
      const [first, ...rest] = set.changes;
      expect(await assign(set)).toEqual({
        ...set,
        changes: [
          { ...first, track: { id: "compute-2", title: "More compute", nodes: [] } },
          ...rest,
        ],
      });
    });
  });

  it("an unsuitable suggestion becomes a valid id", () => {
    const { output } = run({ [PRACTICE]: withNew(newItem('"Q1: Qué pasa?"', "A")) });
    expect(ids(output.writes[PRACTICE] ?? "").at(-1)).toBe("q1-que-pasa");
  });

  it("normalizes agent-suggested beat ids and follows them in tests", () => {
    const layer = "nodes/vpc-basics/L0.md";
    const text = (files[layer] ?? "").replace("::::beat{#b1 ", "::::beat{#Beat_One ");
    const { output, assignments } = run({
      [layer]: text,
      [PRACTICE]: withNew(newItem("q-beat", "A", "Beat_One")),
    });
    expect(output.writes[layer]).toContain("::::beat{#beat-one cite=");
    expect(output.writes[PRACTICE]).toContain("tests: beat-one");
    expect(assignments).toContainEqual({
      namespace: "beat",
      suggested: "Beat_One",
      assigned: "beat-one",
    });
  });

  it("leaves unparseable files and deletions alone", () => {
    const { output } = run({ [PRACTICE]: "items: [\n", "nodes/vpc-basics/L1.md": null });
    expect(output.writes).toEqual({ [PRACTICE]: "items: [\n", "nodes/vpc-basics/L1.md": null });
  });

  it("follows node renames in proposed sources", () => {
    const curriculum = (files["curriculum.yaml"] ?? "").replace(
      "      - id: compute-overview\n",
      "      - id: nat-gateways\n        title: Managed NAT\n      - id: compute-overview\n",
    );
    const result = assignIds(
      {
        writes: { "curriculum.yaml": curriculum },
        proposedSources: { "nat-gateways": [] },
        message: "m",
      },
      IdReservations.fromRig(head),
      "t1",
    );
    expect(Object.keys(result.output.proposedSources ?? {})).toEqual(["nat-gateways-2"]);
  });

  it("its output passes the id-stability gate against HEAD", async () => {
    const { output } = run({
      [PRACTICE]: withNew(newItem("q-vpc-range", "A"), newItem("q-vpc-default-old", "B")),
    });
    const after = await rigFrom(files, output.writes);
    const problems = validateRig(after, { previous: head }).filter((d) => d.code.startsWith("id."));
    expect(problems).toEqual([]);
  });
});
