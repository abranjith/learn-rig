// @module-tag git
import { join } from "node:path";
import { loadRig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { expect, it } from "vitest";
import { NO_TOOLS } from "../../src/agent/profile.js";
import { createScriptedAdapter } from "../../src/agent/scripted.js";
import { planCards } from "../../src/assess/plan.js";
import { assessOp } from "../../src/ops/assess.js";
import { runJob } from "../../src/pipeline/job.js";
import { AUTHOR_SKILLS } from "../helpers/author.js";
import { FIXTURES, makeTempRig } from "../helpers/temp-repo.js";
import { makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";

async function fixture(dir: string) {
  const { rig } = await loadRig(await createFsReader(dir));
  if (rig === undefined) throw new Error("fixture unavailable");
  return rig;
}

it("plans only uncovered rows in active, written layers", async () => {
  const rig = await fixture(join(FIXTURES, "aws-mini"));
  const result = planCards(rig, { what: "cards", node: "vpc-basics" });
  expect(result.tasks).toMatchObject([
    { id: "cards-vpc-basics", data: { rows: [{ id: "r2", level: "L0" }] } },
  ]);
  expect(planCards(rig, { what: "cards", level: "L1" }).tasks).toEqual([]);
  const content = rig.content.get("vpc-basics");
  const [first, second] = content?.layers ?? [];
  if (!content || !first || !second) throw new Error("fixture layers are missing");
  const contentByNode = new Map(rig.content);
  contentByNode.set(content.folder, {
    ...content,
    practice: content.practice.map((item) =>
      item.id === "fc-vpc" ? { ...item, level: "L0" } : item,
    ),
    layers: [first, { ...second, cheatsheets: first.cheatsheets }],
  });
  expect(
    planCards({ ...rig, content: contentByNode }, { what: "cards", level: "L1" }).tasks,
  ).toMatchObject([
    {
      data: {
        rows: [
          { id: "r1", level: "L1" },
          { id: "r2", level: "L1" },
        ],
      },
    },
  ]);
  const spanish = await fixture(join(FIXTURES, "spanish-mini"));
  expect(planCards(spanish, { what: "cards", node: "ser-uses" }).tasks).toHaveLength(1);
});

it("appends a card once and skips it on subsequent jobs", async () => {
  const temp = await makeTempRig("aws-mini");
  const dirs = await makeJobDirs();
  try {
    const before = await snapshot(temp.rigDir);
    let attempts = 0;
    const adapter = createScriptedAdapter({
      script: (spec) => {
        const closed = NO_TOOLS(spec.profile.workspace);
        // No tool is granted; the course's blocked sites are still named, as in every run.
        expect(spec.profile).toEqual({
          ...closed,
          web: { ...closed.web, deniedDomains: ["forum.example.com"] },
        });
        expect(spec.prompt).not.toContain("Planned sources for this challenge");
        expect(spec.outputSchema).toHaveProperty("properties.cards");
        const attempt = attempts++;
        if (attempt === 0) {
          return [
            {
              type: "structured_output",
              value: { cards: [{ from: "r1", front: "Hint: the term", back: "The term" }] },
            },
          ];
        }
        if (attempt === 1) {
          expect(spec.prompt).toContain("assess.card.from");
          expect(spec.prompt).toContain("assess.card.leak");
          expect(spec.prompt).toContain("assess.cards.missing");
          return [
            {
              type: "structured_output",
              value: {
                cards: [
                  { from: "r2", front: "Question one?", back: "The term" },
                  { from: "r2", front: "Question two?", back: "The term" },
                ],
              },
            },
          ];
        }
        expect(spec.prompt).toContain("assess.card.duplicate");
        return [
          {
            type: "structured_output",
            value: {
              cards: [
                {
                  from: "r2",
                  front: "What is the notation for the address range?",
                  back: "CIDR block",
                },
              ],
            },
          },
        ];
      },
    });
    const env = testEnv(temp, dirs, { adapter, skillsDir: AUTHOR_SKILLS });
    const args = { what: "cards", node: "vpc-basics" };
    expect(await runJob(assessOp, temp.rigDir, args, {}, env)).toMatchObject({
      exitCode: 0,
      commits: 1,
    });
    expect(await runJob(assessOp, temp.rigDir, args, {}, env)).toMatchObject({
      exitCode: 0,
      commits: 0,
    });
    expect(adapter.calls).toHaveLength(3);
    const after = await snapshot(temp.rigDir);
    const file = "nodes/vpc-basics/practice.yaml";
    expect(after[file]?.startsWith(before[file] ?? "missing")).toBe(true);
    expect({ ...after, [file]: before[file] }).toEqual(before);
    const rig = await fixture(temp.rigDir);
    expect(validateRig(rig)).toEqual([]);
    expect(rig.content.get("vpc-basics")?.practice.at(-1)).toMatchObject({
      id: "card-r2",
      role: "flashcard",
      level: "L0",
      from: "r2",
    });
  } finally {
    await temp.cleanup();
    await dirs.cleanup();
  }
}, 60000);
