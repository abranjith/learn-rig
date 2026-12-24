// @module-tag git
import { readFileSync } from "node:fs";
import type { PlanEdit } from "@learn-rig/contract";
import { afterEach, describe, expect, it } from "vitest";
import type { CourseOptions } from "../../../packages/contract/test/helpers/course.js";
import { makeCourseRepo, pageWeb } from "../../../packages/runner/test/helpers/course-repo.js";
import type { TempRig } from "../../../packages/runner/test/helpers/temp-repo.js";
import { EDIT_FLAGS } from "../src/commands/plan-edit.js";
import { rig, tempDir } from "./helpers/io.js";

let course: TempRig;
let home: string;
afterEach(() => course?.cleanup());

const start = async (options: CourseOptions = {}) => {
  course = await makeCourseRepo(options);
  home = tempDir("learn-rig-home-");
};
const call = (args: readonly string[], web = pageWeb({})) =>
  rig(args, {
    homedir: home,
    env: course.env as Record<string, string>,
    services: { openWeb: { openPage: web.openPage, pageTool: () => Promise.reject(new Error()) } },
  });
const edit = (args: readonly string[], web?: ReturnType<typeof pageWeb>) =>
  call(["plan", "edit", course.rigDir, ...args], web);
const commits = async () => Number(await course.git("rev-list", "--count", "HEAD"));

describe("rig plan edit", { timeout: 60_000 }, () => {
  it("saves mixed flags in the order of the command line, and the undo works", async () => {
    await start();
    const result = await edit([
      "--remove-topic",
      "water",
      "--order-topics",
      "roots=roots-overview, seeds,soil,roots-boss",
      "--remove-topic=soil",
      "--drop-depth",
      "roots=L2",
      "--json",
    ]);
    expect(result.err).toBe("");
    const job = JSON.parse(result.out);
    expect(job).toMatchObject({ op: "plan-edit", commits: 1, status: "succeeded" });
    expect(job.planReport.notes.map(({ index }: { index: number }) => index)).toEqual([
      0, 0, 1, 2, 2, 3,
    ]);
    const check = await call(["validate", course.rigDir]);
    expect(check.code).toBe(0);
    expect((await call(["revert", job.jobId])).code).toBe(0);
    expect(readFileSync(`${course.rigDir}/curriculum.yaml`, "utf8")).toContain("water");
  });

  it("prints a line per change, then warnings, then how to undo", async () => {
    await start({ planned: { soil: ["https://example.org/a"] } });
    const result = await edit(["--block-site", "example.org"]);
    expect(result.err).toBe("");
    expect(result.out).toMatch(
      /^Blocked example\.org and every site below it\.\nRemoved 1 planned page on example\.org from "Topic soil"\.\nWarning: "Topic soil" has no source left\.\nUndo with `rig revert [0-9A-Z]{26}`\n$/,
    );
    const again = await edit(["--block-site", "example.org"]);
    expect(again).toMatchObject({
      code: 0,
      out: "example.org is already blocked.\nNothing was changed.\n",
    });
  });

  it("without a flag lists the edits, exit 2", async () => {
    await start();
    const result = await edit([]);
    expect(result.code).toBe(2);
    for (const { flag } of EDIT_FLAGS) expect(result.err).toContain(flag);
  });

  it("says why nothing was changed", async () => {
    await start();
    const unknown = await edit(["--remove-topic", "x", "--remove-part", "y"]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('no topic "x"');
    expect(unknown.err).toContain('no part "y"');
    expect((await edit(["--drop-depth", "roots"])).err).toContain("expects <chapter>=<level>");
    expect((await edit(["--remove-topic", "../x"])).code).toBe(2);
    expect(await commits()).toBe(2);
  });

  it("adds a page whose address holds =, and names a page it can't open", async () => {
    await start();
    const good = "https://example.org/a?x=1&y=2";
    const web = pageWeb({ [good]: {} });
    const bad = await edit(
      [`--add-page=soil=${good}`, "--add-page", "soil=https://example.org/no"],
      web,
    );
    expect(bad.code).toBe(1);
    expect(bad.err).toContain("https://example.org/no can't be used");
    expect(bad.err).toContain("Nothing was changed.");
    expect(await commits()).toBe(2);
    const added = await edit([`--add-page=soil=${good}`], web);
    expect(added.out).toContain('Added "A page" (example.org) to "Topic soil".');
    expect((await edit([`--remove-page=soil=${good}`])).code).toBe(0);
  });

  it("an approved course: the page waits, unless its site is allowed in the same call", async () => {
    await start({ status: "approved" });
    const web = pageWeb({ "https://example.org/a": {} });
    const add = "--add-page=soil=https://example.org/a";
    const allowed = await edit([add, "--allow-site", "example.org", "--dry-run"], web);
    expect(allowed.out).not.toContain("rig approve");
    const waiting = await edit([add], web);
    expect(waiting.out).toContain("Run rig approve garden to allow example.org.");
  });

  it("--dry-run prints the same lines and changes nothing", async () => {
    await start();
    const web = pageWeb({});
    const args = ["--remove-topic", "water", "--add-page", "soil=https://example.org/a"];
    const result = await edit([...args, "--dry-run"], web);
    expect(result.code).toBe(0);
    expect(result.out).toContain('Removed the topic "Topic water".');
    expect(result.out).toContain("Pages are not opened in a dry run");
    expect(result.out).toContain("nothing was changed");
    expect(web.asked).toEqual([]);
    expect(await commits()).toBe(2);
    const json = JSON.parse((await edit([...args, "--dry-run", "--json"])).out);
    expect(json.planReport.notes).toHaveLength(3);
  });

  it("shares --json with rig plan", async () => {
    await start();
    const before = await call(["plan", "--json", course.rigDir]);
    const after = await call(["plan", course.rigDir, "--json"]);
    expect(JSON.parse(after.out)).toEqual(JSON.parse(before.out));
    expect((await call(["plan", course.rigDir])).code).toBe(0);
  });
});

it("every flag of the plan has an edit, and none is there twice", () => {
  const sample = (value = "") => (value.includes("=") ? "a=b" : "a");
  const types = EDIT_FLAGS.map(({ value, edit: make }) => make(sample(value)).type);
  const all: Record<PlanEdit["type"], true> = {
    "remove-topic": true,
    "remove-chapter": true,
    "order-topics": true,
    "order-chapters": true,
    "drop-depth": true,
    "order-parts": true,
    "remove-part": true,
    "block-site": true,
    "allow-site": true,
    "add-page": true,
    "remove-page": true,
    "discard-update": true,
    "remove-new": true,
    "answer-request": true,
  };
  expect([...new Set(types)].sort()).toEqual(Object.keys(all).sort());
  expect(types).toHaveLength(Object.keys(all).length + 2);
});

it("names the lesson after allowing its requested site", async () => {
  await start({
    status: "approved",
    files: {
      "nodes/soil/sources.yaml": JSON.stringify({
        records: [],
        requests: [{ site: "new.example", depth: "L0", reason: "More detail" }],
      }),
    },
  });
  const result = await edit(["--allow-site", "new.example"]);
  expect(result.out).toContain("--level L0 --node soil --regenerate");
}, 60000);
