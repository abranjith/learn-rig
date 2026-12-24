// @module-tag git
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PlanEdit } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { planEditOp } from "../../src/ops/plan-edit.js";
import { revertOp } from "../../src/ops/revert.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeCourseRepo, pageWeb } from "../helpers/course-repo.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";
import { commitUpdate } from "../helpers/update.js";

/** Edits of the changes that wait for approval, and answers to requests, in real commits. */

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp?.cleanup();
  await dirs.cleanup();
});

const run = (edits: readonly PlanEdit[], web = pageWeb({})) =>
  runJob(planEditOp, temp.rigDir, { edits }, {}, testEnv(temp, dirs, { openPage: web.openPage }));
const read = (name: string) => readFileSync(join(temp.rigDir, name), "utf8");
/** One commit that only touches these files, and an undo that restores every byte. */
async function savedAndUndone(
  edits: readonly PlanEdit[],
  files: readonly string[],
  check: () => void,
  web = pageWeb({}),
) {
  const before = await snapshot(temp.rigDir);
  const result = await run(edits, web);
  expect(result).toMatchObject({ status: "succeeded", commits: 1 });
  expect((await temp.git("diff", "--name-only", "HEAD~1", "HEAD")).split("\n")).toEqual(files);
  check();
  const undone = await runJob(
    revertOp,
    temp.rigDir,
    { job: result.jobId },
    {},
    testEnv(temp, dirs),
  );
  expect(undone.exitCode).toBe(0);
  expect(await snapshot(temp.rigDir)).toEqual(before);
}

describe("edits of the waiting changes", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    temp = await makeTempRig("aws-mini");
    await commitUpdate(temp);
  });

  it("drops them all, and keeps the range", async () => {
    await savedAndUndone([{ type: "discard-update" }], ["curriculum.yaml"], () => {
      expect(read("curriculum.yaml")).not.toContain("pendingChangeSet");
      expect(read("rig.yaml")).toContain("contract: ^1.4.0");
    });
  });

  it("takes one topic, one page and one site out of them together", async () => {
    const lifecycle =
      "https://docs.aws.amazon.com/ec2/latest/userguide/ec2-instance-lifecycle.html";
    await savedAndUndone(
      [
        { type: "remove-page", topic: "instance-basics", url: lifecycle },
        { type: "remove-new", id: "security" },
      ],
      ["curriculum.yaml"],
      () => {
        const text = read("curriculum.yaml");
        expect(text).toMatch(/args:\s+level: L1\s+tracks:\s+- compute\n/);
        for (const gone of ["owasp.org", lifecycle, "security-overview", "scenarios-security"]) {
          expect(text).not.toContain(gone);
        }
      },
    );
  });

  it("adds a page it opened, and one bad edit in a list changes nothing", async () => {
    const page = "https://iam.example.net/policies";
    const add: PlanEdit = { type: "add-page", topic: "identity-policies", url: page };
    await savedAndUndone(
      [add],
      ["curriculum.yaml"],
      () => expect(read("curriculum.yaml")).toContain(page),
      pageWeb({ [page]: {} }),
    );
    const before = await snapshot(temp.rigDir);
    const bad = run([add, { type: "remove-new", id: "nope" }], pageWeb({ [page]: {} }));
    await expect(bad).rejects.toMatchObject({
      exitCode: 2,
      problems: [expect.stringContaining('"nope"')],
    });
    expect(await snapshot(temp.rigDir)).toEqual(before);
  });
});

describe("answers to requests", { timeout: 60_000 }, () => {
  const SITE = "new.example";
  const PAGE = "https://pages.example.net/beds";
  const requests = [
    { site: SITE, depth: "L0", reason: "More detail" },
    { page: PAGE, depth: "L1", reason: "A drawing" },
  ];
  beforeEach(async () => {
    temp = await makeCourseRepo(
      { status: "approved" },
      { "nodes/soil/sources.yaml": `${JSON.stringify({ records: [], requests })}\n` },
    );
  });
  const answer = (
    kind: "allow" | "refuse" | "dismiss",
    target: Extract<PlanEdit, { type: "answer-request" }>["target"],
  ): PlanEdit => ({ type: "answer-request", target, answer: kind });
  const site = { type: "site", host: SITE } as const;
  const page = { type: "page", url: PAGE, node: "soil" } as const;
  const SOURCES = "nodes/soil/sources.yaml";

  it("allows a site and keeps its requests, which can then be dismissed", async () => {
    await savedAndUndone([answer("allow", site)], ["rig.yaml"], () =>
      expect(read(SOURCES)).toContain(SITE),
    );
    await savedAndUndone(
      [answer("allow", site), answer("dismiss", site)],
      [SOURCES, "rig.yaml"],
      () => expect(read(SOURCES)).not.toContain(SITE),
    );
  });

  it("refuses a site and a page", async () => {
    await savedAndUndone([answer("refuse", site)], [SOURCES, "research.yaml"], () => {
      expect(read(SOURCES)).not.toContain(SITE);
      expect(read(SOURCES)).toContain(PAGE);
      expect(read("research.yaml")).toContain(SITE);
    });
    await savedAndUndone([answer("refuse", page)], [SOURCES], () => {
      expect(read(SOURCES)).not.toContain(PAGE);
      expect(read(SOURCES)).toContain(SITE);
    });
  });

  it("adds a page that opens, and changes nothing for one that doesn't", async () => {
    const before = await snapshot(temp.rigDir);
    const failed = await run([answer("allow", page)]);
    expect(failed).toMatchObject({ exitCode: 1, commits: 0 });
    expect(await snapshot(temp.rigDir)).toEqual(before);
    await savedAndUndone(
      [answer("allow", page)],
      [SOURCES, "rig.yaml"],
      () => {
        expect(read(SOURCES)).toContain("planned");
        expect(read("rig.yaml")).toContain("pages.example.net");
      },
      pageWeb({ [PAGE]: {} }),
    );
  });
});
