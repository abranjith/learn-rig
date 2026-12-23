// @module-tag git
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadRig, parseJobLog, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { expect, it } from "vitest";
import { NO_TOOLS } from "../../src/agent/profile.js";
import { createScriptedAdapter } from "../../src/agent/scripted.js";
import { appendPracticeItems } from "../../src/ids/append.js";
import { IdReservations } from "../../src/ids/reserve.js";
import { jobLogPath } from "../../src/job/log.js";
import { quizOp } from "../../src/ops/quiz.js";
import { revertOp } from "../../src/ops/revert.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { parseStructured } from "../../src/practice/structured.js";
import { quizOutputSchema } from "../../src/quiz/collect.js";
import { checkQuizArgs } from "../../src/quiz/plan.js";
import { AUTHOR_SKILLS } from "../helpers/author.js";
import { FIXTURES, makeTempRig } from "../helpers/temp-repo.js";
import { makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";

const args = { node: "vpc-basics", level: "L0", count: 2 };
const practice = "nodes/vpc-basics/practice.yaml";
const question = (id: string, prompt: string, tests = "b1") => ({
  id,
  tests,
  payload: {
    prompt,
    options: [
      { id: "a", text: "First answer" },
      { id: "b", text: "Second answer" },
    ],
    answer: ["a"],
    explanation: "The first beat explains the difference.",
  },
});
const questions = [
  question("q-vpc-range", "What sets the outer boundary?"),
  question("q-extra", "Which part defines the range?"),
];

it("appends without rewriting existing items and claims retired or repeated ids safely", () => {
  const previous = "items:\r\n  - id: old # retain this\r\n    retired: true\r\n";
  const item = { id: "Old", kind: "choice", role: "follow_up" as const, payload: {} };
  const reservations = IdReservations.fromRig(undefined);
  const result = appendPracticeItems(previous, [item, item], reservations, "quiz");
  expect(result.text.startsWith(previous)).toBe(true);
  expect(result.added.map(({ assigned }) => assigned)).toEqual(["old-2", "old-3"]);
  expect(appendPracticeItems(undefined, [item], reservations, "quiz").text).toContain("items:\n");
  expect(appendPracticeItems("items: [ ] # empty\n", [item], reservations, "quiz").text).toContain(
    "# empty",
  );
});

it("reports structured field paths and rejects nodes without the requested layer", async () => {
  const { rig } = await loadRig(await createFsReader(join(FIXTURES, "aws-mini")));
  expect(rig).toBeDefined();
  expect(checkQuizArgs({ ...args, node: "networking-boss" }, rig)).toEqual([
    "boss nodes get scenarios from rig assess",
  ]);
  expect(checkQuizArgs({ ...args, node: "nat-gateways" }, rig)[0]).toContain("retired node");
  expect(checkQuizArgs({ ...args, node: "subnets-and-routing", level: "L1" }, rig)).toEqual([
    "write L1 first with rig author",
  ]);
  expect(checkQuizArgs({ ...args, level: "L2" }, rig)[0]).toContain("not declared");
  expect(parseStructured(undefined, quizOutputSchema, practice, "quiz.output")).toMatchObject({
    diagnostics: [{ code: "quiz.output.missing" }],
  });
  expect(
    parseStructured(
      {
        questions: [
          {
            ...question("x", "A question"),
            payload: { ...question("x", "A question").payload, answer: "a" },
          },
        ],
      },
      quizOutputSchema,
      practice,
      "quiz.output",
    ),
  ).toMatchObject({
    diagnostics: [{ code: "quiz.output.invalid", field: "questions[0].payload.answer" }],
  });
});

it("runs with no tools, retries invalid output, commits only the append and reverts it", async () => {
  const temp = await makeTempRig("aws-mini");
  const dirs = await makeJobDirs();
  try {
    const before = await snapshot(temp.rigDir);
    let calls = 0;
    const env = testEnv(temp, dirs, {
      skillsDir: AUTHOR_SKILLS,
      adapter: createScriptedAdapter({
        script: (spec) => {
          const closed = NO_TOOLS(spec.profile.workspace);
          // No tool is granted; the course's blocked sites are still named, as in every run.
          expect(spec.profile).toEqual({
            ...closed,
            web: { ...closed.web, deniedDomains: ["forum.example.com"] },
          });
          expect(spec.outputSchema).toMatchObject({
            $schema: "http://json-schema.org/draft-07/schema#",
          });
          expect(spec.outputSchema).toHaveProperty("properties.questions");
          expect(spec.prompt).toContain("What do you choose when you create a VPC?");
          expect(spec.prompt).not.toContain("status: reviewed");
          const attempt = calls++;
          if (attempt === 1) expect(spec.prompt).toContain("quiz.count");
          if (attempt === 2) {
            expect(spec.prompt).toContain("quiz.duplicate");
            expect(spec.prompt).toContain("practice.tests.unknown");
          }
          const output =
            attempt === 0
              ? questions.slice(0, 1)
              : attempt === 1
                ? [
                    question("q-copy", "WHAT DO YOU CHOOSE WHEN YOU CREATE A VPC?", "b9"),
                    questions[1],
                  ]
                : questions;
          return [{ type: "structured_output", value: { questions: output } }];
        },
      }),
    });
    const dry = await dryRunJob(quizOp, temp.rigDir, args, {}, env);
    expect(dry).toMatchObject({ exitCode: 0, tasks: [{ id: "quiz-vpc-basics-l0" }] });
    expect(await readdir(dirs.jobsDir)).toEqual([]);
    const result = await runJob(quizOp, temp.rigDir, args, {}, env);
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(calls).toBe(3);
    expect(await temp.git("log", "-1", "--format=%B")).toContain(
      "Rig-Scope: node:vpc-basics/L0/quiz",
    );
    const after = await snapshot(temp.rigDir);
    expect(after[practice]?.startsWith(before[practice] ?? "missing")).toBe(true);
    expect({ ...after, [practice]: before[practice] }).toEqual(before);
    const loaded = await loadRig(await createFsReader(temp.rigDir));
    if (loaded.rig === undefined) throw new Error("rig did not load");
    expect([...loaded.diagnostics, ...validateRig(loaded.rig)]).toEqual([]);
    expect(
      loaded.rig.content
        .get(args.node)
        ?.practice.slice(-2)
        .map(({ id, role, level }) => ({ id, role, level })),
    ).toEqual([
      { id: "q-vpc-range-2", role: "follow_up", level: "L0" },
      { id: "q-extra", role: "follow_up", level: "L0" },
    ]);
    const text = await readFile(jobLogPath(dirs.jobsDir, result.jobId), "utf8");
    expect(text).toContain("quiz.count");
    expect(parseJobLog(text).events).toContainEqual(
      expect.objectContaining({
        type: "ids_assigned",
        practice: { kept: [], retired: [], added: ["q-vpc-range-2", "q-extra"] },
      }),
    );
    const reverted = await runJob(revertOp, temp.rigDir, { job: result.jobId }, {}, env);
    expect(reverted.exitCode).toBe(0);
    expect(await snapshot(temp.rigDir)).toEqual(before);
    expect(await readFile(join(temp.rigDir, practice), "utf8")).toBe(before[practice]);
  } finally {
    await temp.cleanup();
    await dirs.cleanup();
  }
}, 60000);
