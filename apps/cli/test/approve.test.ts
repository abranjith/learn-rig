// @module-tag git
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeCourseRepo, pageWeb } from "../../../packages/runner/test/helpers/course-repo.js";
import { fakeWeb } from "../../../packages/runner/test/helpers/web.js";
import { type GitRig, gitRig } from "./helpers/git-rig.js";
import { rig } from "./helpers/io.js";

const PENDING = [
  "pendingChangeSet:",
  "  note: Clearer network track",
  "  changes:",
  "    - type: rename",
  "      id: vpc-basics",
  "      newId: vpc-fundamentals",
  "    - type: retire",
  "      id: instance-basics",
  "",
].join("\n");

async function edited(
  name: "aws-mini" | "swimming-mini",
  edit: (text: string) => string,
): Promise<GitRig> {
  const repo = await gitRig(name);
  const path = join(repo.rigDir, "curriculum.yaml");
  writeFileSync(path, edit(readFileSync(path, "utf8")));
  await repo.git("commit", "-qam", "prepare");
  return repo;
}

describe("rig approve", { timeout: 60_000 }, () => {
  it("approves a proposed topic list and prints the outline, proposals and next step", async () => {
    const repo = await edited("swimming-mini", (t) =>
      t.replace("status: approved", "status: proposed"),
    );
    const result = await rig(["approve", repo.rigDir], { env: repo.env });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("Approved topic list (approved):");
    expect(result.out).toContain("Kind proposals (reviewed as spec-lite features");
    expect(result.out).toContain("proposals/practice-log.md: Practice log");
    expect(result.out).toMatch(/Next: rig author \S+ --level L0/);
    expect(await repo.git("log", "-1", "--format=%B")).toContain("Rig-Op: approve");
  });

  it("applies a change set and prints the changes and the moved folders", async () => {
    const repo = await edited("aws-mini", (t) => `${t}${PENDING}`);
    const result = await rig(["approve", repo.rigDir], {
      env: repo.env,
      services: { openWeb: fakeWeb().env },
    });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain('Applied the change set ("Clearer network track"):');
    expect(result.out).toContain("~ rename vpc-basics → vpc-fundamentals");
    expect(result.out).toContain("- retire instance-basics");
    expect(result.out).toContain("moved nodes/vpc-basics/ to nodes/vpc-fundamentals/");
    expect(existsSync(join(repo.rigDir, "nodes", "vpc-fundamentals", "L0.md"))).toBe(true);
  });

  it("an approved rig with no pending set says so and exits 0", async () => {
    const repo = await gitRig();
    const result = await rig(["approve", repo.rigDir], { env: repo.env });
    expect(result.code).toBe(0);
    expect(result.out).toContain("the curriculum is already approved; nothing to approve");
    expect(await repo.git("rev-list", "--count", "HEAD")).toBe("1");
  });

  it("--dry-run prints the change list and a unified diff, and writes nothing", async () => {
    const repo = await edited("aws-mini", (t) => `${t}${PENDING}`);
    const head = await repo.git("rev-parse", "HEAD");
    const result = await rig(["approve", repo.rigDir, "--dry-run"], { env: repo.env });
    expect(result.code).toBe(0);
    expect(result.out).toContain("~ rename vpc-basics → vpc-fundamentals");
    expect(result.out).toContain("--- a/curriculum.yaml");
    expect(result.out).toContain("+++ b/curriculum.yaml");
    expect(result.out).toContain("-      - id: vpc-basics");
    expect(result.out).toContain("+      - id: vpc-fundamentals");
    expect(result.out).toContain("-pendingChangeSet:");
    expect(await repo.git("rev-parse", "HEAD")).toBe(head);
    expect(await repo.git("status", "--porcelain")).toBe("");
  });

  it("--json prints the job result", async () => {
    const repo = await edited("swimming-mini", (t) =>
      t.replace("status: approved", "status: proposed"),
    );
    const result = await rig(["approve", repo.rigDir, "--json"], { env: repo.env });
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({
      op: "approve",
      status: "succeeded",
      commits: 1,
    });
  });
});

describe("rig approve with planned pages", { timeout: 60_000 }, () => {
  const PAGE = "https://new.example.net/a?x=1&y=2";
  const run = (course: { env: unknown }, args: string[], pages = {}) =>
    rig(args, {
      env: course.env as Record<string, string>,
      services: {
        openWeb: {
          openPage: pageWeb(pages).openPage,
          pageTool: () => Promise.reject(new Error("no page tool")),
        },
      },
    });

  it("an approved course: names a page that fails, then the site it allows, then nothing", async () => {
    const course = await makeCourseRepo({ status: "approved", planned: { soil: [PAGE] } });
    try {
      const waiting = await run(course, ["plan", course.rigDir]);
      expect(waiting.out).toContain("new.example.net: 1 topic, waiting for approval");
      const failed = await run(course, ["approve", course.rigDir]);
      expect(failed.code).toBe(1);
      expect(failed.out).toContain("1 planned page must open before approval.");
      expect(failed.out).toContain('for "Topic soil":');
      expect(failed.out).toContain(`rig plan edit garden --remove-page "soil=${PAGE}"`);
      expect(failed.out).toContain("run rig approve again");
      const done = await run(course, ["approve", course.rigDir], { [PAGE]: {} });
      expect(done.err).toBe("");
      expect(done.out).toContain(
        "Lessons may now read these sites, each with the sites below it:\n  new.example.net\n",
      );
      expect(done.out).toContain("Note: these topics have no source yet:\n  Chapter roots:");
      const again = await run(course, ["approve", course.rigDir]);
      expect(again.code).toBe(0);
      expect(again.out).toContain("nothing to approve");
    } finally {
      await course.cleanup();
    }
  });

  it("a researched plan with a topic without a source exits 3", async () => {
    const course = await makeCourseRepo({ planned: { soil: [PAGE] } });
    try {
      for (const flags of [[], ["--dry-run"]]) {
        const refused = await run(course, ["approve", course.rigDir, ...flags]);
        expect(refused.code).toBe(3);
        expect(refused.err + refused.out).toContain('Chapter fruit: "fruit at a glance"');
      }
    } finally {
      await course.cleanup();
    }
  });
});
