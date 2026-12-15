import { validateRig } from "@learn-rig/contract";
import { beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type ProposedPracticeItem, reconcilePracticeItems } from "../../src/ids/reconcile.js";
import { IdReservations } from "../../src/ids/reserve.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";

const files = fixtureFiles("aws-mini");
const PRACTICE = "nodes/vpc-basics/practice.yaml";
const previous = files[PRACTICE] ?? "";
let head: Awaited<ReturnType<typeof rigFrom>>;
beforeAll(async () => {
  head = await rigFrom(files);
});

type Item = ProposedPracticeItem & { retired?: boolean };
const items = (text: string) => (parse(text) as { items: Item[] }).items;
const L0 = { role: "follow_up" as const, level: "L0" };

/** The current L0 follow-ups (not bridge), as the agent would re-propose them. */
function currentL0(): ProposedPracticeItem[] {
  return items(previous)
    .filter(
      (i) =>
        i.role === "follow_up" && i.level === "L0" && i.bridge === undefined && i.retired !== true,
    )
    .map(({ retired: _r, ...rest }) => rest as ProposedPracticeItem);
}

const run = (proposed: ProposedPracticeItem[], scope = L0) =>
  reconcilePracticeItems(previous, proposed, scope, IdReservations.fromRig(head), "t1");

describe("reconcilePracticeItems", () => {
  it("keeps other entries byte-identical in a flow-style pool", async () => {
    const foreign =
      "{id: foreign, kind: choice, role: follow_up, level: L1, tests: b1, payload: {ref: two}}";
    const flow = `items: [{id: target, kind: choice, role: follow_up, level: L0, tests: b1, payload: {ref: one}}, ${foreign}, ]\n`;
    const result = await reconcilePracticeItems(
      flow,
      [
        {
          id: "fresh",
          kind: "choice",
          role: "follow_up",
          level: "L0",
          tests: "b2",
          payload: { ref: "three" },
        },
      ],
      L0,
      IdReservations.fromRig(undefined),
      "flow",
    );
    expect(result.text).toContain(foreign);
    expect(items(result.text)).toMatchObject([
      { id: "target", retired: true },
      { id: "foreign" },
      { id: "fresh" },
    ]);
  });
  it("keeps a question id and retargets just the references", async () => {
    const [region, range] = currentL0();
    if (region === undefined || range === undefined) throw new Error("fixture changed");
    const result = await run([region, { ...range, tests: "b4", from: "related" }]);
    expect(result.retargeted).toEqual([
      { id: range.id, from: { tests: range.tests }, to: { tests: "b4", from: "related" } },
    ]);
    expect(result.text).toBe(
      previous
        .replace(`  - id: ${range.id}\n`, `  - id: ${range.id}\n    from: related\n`)
        .replace(`    tests: ${range.tests}\n`, "    tests: b4\n"),
    );
  });

  it("keeps only one id when a proposal repeats the same previous question", async () => {
    const [region] = currentL0();
    if (region === undefined) throw new Error("fixture changed");
    const result = await run([region, region]);
    expect(result.kept).toEqual([region.id]);
    expect(result.added.map(({ assigned }) => assigned)).toEqual([`${region.id}-2`]);
  });
  it("an unchanged pool keeps every id and the file byte-identical", async () => {
    const result = await run(currentL0());
    expect(result.kept).toEqual(["q-vpc-region", "q-vpc-range"]);
    expect(result.retired).toEqual([]);
    expect(result.added).toEqual([]);
    expect(result.text).toBe(previous);
  });

  it("matches on content, not on the id the agent used", async () => {
    const shuffled = currentL0()
      .reverse()
      .map((item, index) => ({ ...item, id: `whatever-${index}` }));
    const result = await run(shuffled);
    expect([...result.kept].sort()).toEqual(["q-vpc-range", "q-vpc-region"]);
    expect(result.text).toBe(previous);
  });

  it("a changed answer gets a new id and the old item is retired", async () => {
    const [region, range] = currentL0();
    if (region === undefined || range === undefined) throw new Error("fixture changed");
    const changed = { ...region, payload: { ...region.payload, answer: ["b"] } };
    const result = await run([changed, range]);
    expect(result.kept).toEqual(["q-vpc-range"]);
    expect(result.retired).toEqual(["q-vpc-region"]);
    expect(result.added).toEqual([
      { namespace: "item", suggested: "q-vpc-region", assigned: "q-vpc-region-2" },
    ]);
    const after = items(result.text);
    expect(after.find((i) => i.id === "q-vpc-region")?.retired).toBe(true);
    expect(after.at(-1)).toMatchObject({ id: "q-vpc-region-2", payload: { answer: ["b"] } });
  });

  it("an item the agent left out is retired, not deleted", async () => {
    const [region] = currentL0();
    if (region === undefined) throw new Error("fixture changed");
    const result = await run([region]);
    expect(result.retired).toEqual(["q-vpc-range"]);
    expect(items(result.text).map((i) => i.id)).toEqual(items(previous).map((i) => i.id));
  });

  it("an agent that reuses an old id for new content gets a new id", async () => {
    const reused: ProposedPracticeItem = {
      id: "q-vpc-range",
      kind: "choice",
      role: "follow_up",
      level: "L0",
      tests: "b1",
      payload: {
        prompt: "Brand new?",
        options: [
          { id: "a", text: "x" },
          { id: "b", text: "y" },
        ],
        answer: ["a"],
        explanation: "e",
      },
    };
    const result = await run([...currentL0(), reused]);
    expect(result.added[0]?.assigned).toBe("q-vpc-range-2");
  });

  it("a retired previous item never matches", async () => {
    const old = items(previous).find((i) => i.id === "q-vpc-default-old");
    if (old === undefined) throw new Error("fixture changed");
    const { retired: _r, ...again } = old;
    const result = await run([...currentL0(), again as ProposedPracticeItem]);
    expect(result.added[0]?.assigned).toBe("q-vpc-default-old-2");
  });

  it("out-of-scope items stay byte-identical (inserted lines aside)", async () => {
    const [region] = currentL0();
    if (region === undefined) throw new Error("fixture changed");
    const result = await run([region]);
    const removedInsert = result.text.replace("    retired: true\n", "");
    expect(removedInsert).toBe(previous);
  });

  it("appends new items in the file's indentation", async () => {
    const fresh: ProposedPracticeItem = {
      id: "q-fresh",
      kind: "choice",
      role: "follow_up",
      level: "L0",
      tests: "b1",
      payload: {
        prompt: "P",
        options: [
          { id: "a", text: "x" },
          { id: "b", text: "y" },
        ],
        answer: ["a"],
        explanation: "e",
      },
    };
    const result = await run([...currentL0(), fresh]);
    expect(result.text.startsWith(previous)).toBe(true);
    expect(result.text.slice(previous.length)).toMatch(/^ {2}- id: q-fresh\n {4}kind: choice\n/);
  });

  it("two new items with the same suggested id get different ids", async () => {
    const [region] = currentL0();
    if (region === undefined) throw new Error("fixture changed");
    const a = { ...region, id: "q-dup", payload: { ...region.payload, prompt: "A" } };
    const b = { ...region, id: "q-dup", payload: { ...region.payload, prompt: "B" } };
    const result = await run([...currentL0(), a, b]);
    expect(result.added.map((x) => x.assigned)).toEqual(["q-dup", "q-dup-2"]);
  });

  it("a retry of the same task assigns the same ids", async () => {
    const [region] = currentL0();
    if (region === undefined) throw new Error("fixture changed");
    const reservations = IdReservations.fromRig(head);
    const fresh = { ...region, id: "q-again", payload: { ...region.payload, prompt: "N" } };
    const first = await reconcilePracticeItems(previous, [fresh], L0, reservations, "t1");
    const second = await reconcilePracticeItems(previous, [fresh], L0, reservations, "t1");
    expect(second.text).toBe(first.text);
  });

  it("creates a pool from nothing", async () => {
    const [region] = currentL0();
    if (region === undefined) throw new Error("fixture changed");
    const result = await reconcilePracticeItems(
      undefined,
      [{ ...region, id: "q-new" }],
      L0,
      IdReservations.fromRig(undefined),
      "t1",
    );
    expect(items(result.text).map((i) => i.id)).toEqual(["q-new"]);
  });

  it("the result passes the id-stability gate against HEAD", async () => {
    const [region, range] = currentL0();
    if (region === undefined || range === undefined) throw new Error("fixture changed");
    const result = await run([{ ...region, payload: { ...region.payload, answer: ["b"] } }, range]);
    const after = await rigFrom(files, { [PRACTICE]: result.text });
    expect(validateRig(after, { previous: head }).filter((d) => d.code.startsWith("id."))).toEqual(
      [],
    );
  });

  it("scopes by bridge: bridge items are out of scope for a plain pool", async () => {
    const result = await run(currentL0(), { role: "follow_up", level: "L0" });
    expect(result.retired).not.toContain("q-vpc-azure-vnet");
    const bridged = await run([], { role: "follow_up", level: "L0", bridge: "azure" } as typeof L0);
    expect(bridged.retired).toEqual(["q-vpc-azure-vnet"]);
  });
});
