import { describe, expect, it } from "vitest";
import { type ChangeSet, changeSetSchema, usesUpdateFeatures } from "../../src/index.js";
import {
  check,
  errorsOf,
  paperRigFiles,
  type RigFiles,
  withCode,
  withUpdate,
} from "../helpers/rig-files.js";

const CURRICULUM = "curriculum.yaml";
const aws = () => paperRigFiles("aws-mini");

const withChanges = (
  files: RigFiles,
  changes: readonly object[],
  extra: object = {},
): RigFiles => ({
  ...files,
  [CURRICULUM]: `${files[CURRICULUM]}pendingChangeSet: ${JSON.stringify({ note: "More.", changes, ...extra })}\n`,
});

const topic = (id: string, extra: object = {}) => ({ id, title: id, ...extra });
const chapter = (id: string, nodes = [topic(`${id}-topic`)], extra: object = {}) => ({
  type: "add-track",
  track: { id, title: id, nodes },
  ...extra,
});
const part = (tracks?: string[]) => ({
  type: "add-phase",
  phase: {
    id: "more",
    title: "More",
    op: "author",
    args: { level: "L1", ...(tracks === undefined ? {} : { tracks }) },
  },
});
const RETIRE = { type: "retire", id: "compute-overview" };

describe("an update in the pending change set (Rig Contract 1.4)", () => {
  it("the fixture validates with no errors and no warnings", async () => {
    const { result, diagnostics } = await check(withUpdate(await aws()));
    expect(diagnostics).toEqual([]);
    const set = result.rig?.curriculum?.pendingChangeSet;
    expect(set?.changes.map(({ type }) => type)).toEqual(["add-track", "add-phase", "add-phase"]);
    expect(set?.sites).toEqual(["owasp.org"]);
    expect(set?.sources?.map(({ node }) => node)).toEqual([
      "security-overview",
      "identity-policies",
      "instance-basics",
    ]);
  });

  it.each(["^1.3.0", '">=1.0.0"', '"*"'])("the range %s is refused", async (range) => {
    const found = withCode(
      (await check(withUpdate(await aws(), range))).diagnostics,
      "manifest.contract.feature",
    );
    expect(found.filter(({ message }) => message.includes("1.4.0"))).toEqual([
      expect.objectContaining({
        severity: "error",
        file: "rig.yaml",
        field: "contract",
        message: expect.stringContaining(
          "`pendingChangeSet` uses new chapters, parts, sources or sites, which need Rig Contract 1.4.0; declare a range such as `^1.4.0`",
        ),
      }),
    ]);
  });

  it.each(["^1.4.0", '">=1.4.0 <2"'])("the range %s is accepted", async (range) => {
    expect(errorsOf((await check(withUpdate(await aws(), range))).diagnostics)).toEqual([]);
  });

  it("a set with only the older changes needs no newer range", async () => {
    const { diagnostics } = await check(withChanges(await aws(), [RETIRE]));
    expect(diagnostics).toEqual([]);
  });

  it.each([
    ["sources", { sources: [] }],
    ["sites", { sites: [] }],
    ["leftOut", { leftOut: [] }],
  ])("the key `%s` alone needs the range, even when empty", async (_key, extra) => {
    const { diagnostics } = await check(withChanges(await aws(), [RETIRE], extra));
    expect(withCode(diagnostics, "manifest.contract.feature")).toHaveLength(1);
  });

  const refs = async (changes: readonly object[]) =>
    withCode(
      (await check(withChanges(await aws(), changes))).diagnostics,
      "changeSet.ref.unknown",
    ).map(({ field }) => field);

  it("reads changes in order, so only an earlier new chapter can be named", async () => {
    expect(await refs([chapter("a"), chapter("b", undefined, { afterTrack: "a" })])).toEqual([]);
    expect(await refs([chapter("b", undefined, { afterTrack: "a" }), chapter("a")])).toEqual([
      "pendingChangeSet.changes[0].afterTrack",
    ]);
    expect(await refs([chapter("a"), part(["a", "compute"])])).toEqual([]);
    expect(await refs([part(["compute", "a"]), chapter("a")])).toEqual([
      "pendingChangeSet.changes[0].phase.args.tracks[1]",
    ]);
    expect(await refs([part()])).toEqual([]);
  });

  it("a topic is not a chapter", async () => {
    expect(await refs([chapter("a", undefined, { afterTrack: "vpc-basics" })])).toEqual([
      "pendingChangeSet.changes[0].afterTrack",
    ]);
    expect(await refs([part(["vpc-basics"])])).toEqual([
      "pendingChangeSet.changes[0].phase.args.tracks[0]",
    ]);
  });

  it("topics of a new chapter may need each other, and later changes may name them", async () => {
    const nodes = [topic("one", { requires: ["two"] }), topic("two", { requires: ["nope"] })];
    expect(
      await refs([
        chapter("a", nodes),
        { type: "add", track: "a", node: topic("three", { requires: ["one"] }), after: "two" },
        { type: "move", id: "instance-basics", toTrack: "a" },
      ]),
    ).toEqual(["pendingChangeSet.changes[0].track.nodes[1].requires[0]"]);
  });

  it("refuses an empty chapter, an empty source list and a bad site", async () => {
    const parse = (changes: object[], extra: object = {}) =>
      changeSetSchema.safeParse({ note: "x", changes, ...extra }).success;
    expect(parse([chapter("a", [])])).toBe(false);
    expect(parse([RETIRE], { sources: [{ node: "vpc-basics", planned: [] }] })).toBe(false);
    expect(parse([RETIRE], { sites: ["https://owasp.org"] })).toBe(false);
    expect(parse([{ ...chapter("a"), after: "compute" }])).toBe(false);
    expect(parse([chapter("a")], { sites: ["owasp.org"] })).toBe(true);
  });

  it("says which sets use the additions", () => {
    const set = (extra: object): ChangeSet =>
      changeSetSchema.parse({ note: "x", changes: [RETIRE], ...extra });
    expect(usesUpdateFeatures(undefined)).toBe(false);
    expect(usesUpdateFeatures({})).toBe(false);
    expect(usesUpdateFeatures({ pendingChangeSet: set({}) })).toBe(false);
    expect(usesUpdateFeatures({ pendingChangeSet: set({ sites: [] }) })).toBe(true);
    expect(usesUpdateFeatures({ pendingChangeSet: set({ changes: [chapter("a")] }) })).toBe(true);
    expect(usesUpdateFeatures({ pendingChangeSet: set({ changes: [part()] }) })).toBe(true);
  });
});
