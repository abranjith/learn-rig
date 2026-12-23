// @module-tag git

import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createScriptedAdapter } from "@learn-rig/runner";
import { expect, it } from "vitest";
import {
  eventsOf,
  failure,
  fakeTime,
  ofType,
  usageLimit,
} from "../../../packages/runner/test/helpers/build-course.js";
import { scenario } from "../../../packages/runner/test/helpers/scenario.js";
import { writeAuthorOutput } from "./helpers/build-output.js";
import { gitRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

it("previews committed parts without locks, logs or an agent", async () => {
  const repo = await gitRig("aws-mini");
  const homedir = tempDir();
  const io = { homedir, env: repo.env };
  const args = ["build", repo.rigDir, "--dry-run"];
  const text = await rig(args, io);
  expect(text.code).toBe(0);
  expect(text.out).toContain("Part 1 of 3: Overview of every topic");
  const json = JSON.parse((await rig([...args, "--json"], io)).out);
  expect(json).toMatchObject({
    approved: true,
    needsRangeRaise: false,
    parts: [{ unit: "lesson" }, { unit: "lesson" }, { unit: "challenge" }],
  });
  for (const name of ["jobs", "builds", "locks"]) {
    const path = join(homedir, "learn-rig", name);
    if (existsSync(path)) expect(readdirSync(path)).toEqual([]);
  }
}, 60000);

it("runs each unfinished part in order, then needs no job", async () => {
  const repo = await gitRig("aws-mini");
  const homedir = tempDir();
  const adapter = createScriptedAdapter({
    script: ({ op, profile }) => {
      expect(profile.web.fetchDomains).toEqual([]);
      if (op === "assess")
        return [
          {
            type: "structured_output",
            value: {
              scenarios: [
                scenario("one", "First design"),
                scenario("two", "Second design"),
                scenario("three", "Third design"),
              ],
            },
          },
        ];
      writeAuthorOutput(profile.workspace, { level: "L1", cite: "s1", bridge: "azure" });
      return [];
    },
  });
  const io = {
    homedir,
    env: repo.env,
    services: {
      adapter,
      fetch: (async () => new Response("fixture text ".repeat(30))) as typeof fetch,
    },
  };
  await rig(["sources", "add", "aws-docs", "--mcp-command", "unused"], io);
  const result = await rig(["build", repo.rigDir, "--json"], io);
  expect(result.code, result.out + result.err).toBe(0);
  const summary = JSON.parse(result.out);
  expect(summary).toMatchObject({ reason: "complete", commits: 2 });
  expect(adapter.calls.map((c) => c.op)).toEqual(["author", "assess"]);
  const messages = await repo.git("log", "-2", "--format=%B");
  expect(messages.split(`Rig-Parent: ${summary.buildId}`)).toHaveLength(3);
  const done = await rig(["build", repo.rigDir], io);
  expect(done.out).toContain("Every part is done");
  expect(adapter.calls).toHaveLength(2);
}, 120000);

/** The agent, the network and the terminal of the tests below. */
function scriptedIo(
  repo: Awaited<ReturnType<typeof gitRig>>,
  handler: (work: string, workspace: string) => ReturnType<typeof failure> | undefined = () =>
    undefined,
) {
  const homedir = tempDir();
  const work: string[] = [];
  const time = fakeTime();
  const adapter = createScriptedAdapter({
    script: ({ op, profile }) => {
      // The course also uses a private source, so nothing may read the live web.
      expect(profile.web).toMatchObject({ fetchDomains: [], search: false });
      const { workspace } = profile;
      const [, node, level] =
        op === "assess"
          ? []
          : (/# Author (\S+) at (L\d)/.exec(readFileSync(join(workspace, "task.md"), "utf8")) ??
            []);
      const about = level === undefined ? "challenge" : `${node}/${level}`;
      work.push(about);
      const other = handler(about, workspace);
      if (other) return other;
      if (level === undefined) {
        const scenarios = ["one", "two", "three", "four"].map((n) => scenario(n, `Design ${n}`));
        return [{ type: "structured_output", value: { scenarios } }];
      }
      writeAuthorOutput(workspace, { level, cite: "s1" });
      return [];
    },
  });
  const io = {
    homedir,
    env: repo.env,
    services: {
      adapter,
      time,
      fetch: (async () => new Response("fixture text ".repeat(200))) as typeof fetch,
    },
  };
  const home = join(homedir, "learn-rig");
  const files = (name: string) =>
    existsSync(join(home, name)) ? readdirSync(join(home, name)) : [];
  return {
    io,
    work,
    time,
    files,
    events: (id: string) => eventsOf({ jobsDir: join(home, "jobs") }, id),
    addSource: () => rig(["sources", "add", "aws-docs", "--mcp-command", "unused"], io),
  };
}

/** The sample course before anything is written: a proposed outline with its sources. */
async function emptyCourse() {
  const repo = await gitRig("aws-mini");
  const edit = (name: string, change: (text: string) => string) => {
    const path = join(repo.rigDir, name);
    writeFileSync(path, change(readFileSync(path, "utf8")));
  };
  edit("curriculum.yaml", (text) => text.replace("status: approved", "status: proposed"));
  edit("rig.yaml", (text) => text.replace(/^bridges:\n(?: .*\n)+/m, ""));
  rmSync(join(repo.rigDir, "calibration"), { recursive: true });
  edit("nodes/vpc-basics/sources.yaml", (text) => text.replace(/^ +bridge: azure\n/m, ""));
  // Every topic needs a planned page before approval.
  for (const node of ["networking-overview", "compute-overview", "instance-basics"])
    edit(`nodes/${node}/sources.yaml`, (text) =>
      [
        text.trimEnd(),
        "planned:",
        `  - id: ${node}-page`,
        `    via: { type: web, tool: web, url: "https://docs.aws.amazon.com/${node}.html" }`,
        `    title: ${node}`,
        "    mediaType: text/html",
        "    why: It explains the topic.",
        "    openedAt: 2026-12-23T10:00:00Z",
        "    chars: 2600",
        "",
      ].join("\n"),
    );
  const nodes = join(repo.rigDir, "nodes");
  for (const node of readdirSync(nodes))
    for (const name of ["L0.md", "L1.md", "practice.yaml", "bridges"])
      rmSync(join(nodes, node, name), { recursive: true, force: true });
  await repo.git("add", "-A");
  await repo.git("commit", "-qm", "outline only");
  return repo;
}

it("refuses a course it can't build, and a bad spending limit, before writing a log", async () => {
  const repo = await emptyCourse();
  const { io, work, files } = scriptedIo(repo);
  const proposed = await rig(["build", repo.rigDir], io);
  expect(proposed.code).toBe(3);
  expect(proposed.err).toContain("rig approve");
  expect((await rig(["build", "no-such-course"], io)).code).toBe(2);
  for (const limit of ["0", "-1", "lots", "0.01"]) {
    const refused = await rig(["build", repo.rigDir, "--approve", `--max-total-usd=${limit}`], io);
    expect(refused.code, limit).toBe(2);
    expect(refused.err).toContain("--max-total-usd");
  }
  expect(work).toEqual([]);
  for (const name of ["jobs", "builds", "locks"]) expect(files(name)).toEqual([]);
}, 60000);

it("builds a whole course over a pause, a usage limit, a failed lesson and two undos", async () => {
  const repo = await emptyCourse();
  const { rigDir } = repo;
  let limited = false;
  let failed = false;
  const page = "https://docs.aws.amazon.com/vpc/latest/userguide/how-it-works.html";
  const { io, work, time, files, events, addSource } = scriptedIo(repo, (about, workspace) => {
    if (about === "vpc-basics/L1" && !limited) {
      limited = true;
      return usageLimit(new Date(time.clock().getTime() + 180_000).toISOString());
    }
    if (about === "subnets-and-routing/L1" && !failed) {
      failed = true;
      writeFileSync(
        join(workspace, "site-requests.json"),
        JSON.stringify([{ page, reason: "It explains the routing order." }]),
      );
      return failure();
    }
    return undefined;
  });
  await addSource();
  const states = (id: string) =>
    ofType(events(id), "build_state").map(({ state, reason }) => [state, reason]);
  const idle = () => {
    expect(files("locks").filter((name) => name.endsWith(".lock"))).toEqual([]);
    expect(files("builds")).toEqual([]);
  };
  const undoId = (out: string) => /Undo with rig revert (\S+)/.exec(out)?.[1] ?? "";
  const build = ["build", rigDir, "--concurrency", "1"];

  const first = await rig([...build, "--approve", "--pause-after-part"], io);
  expect(first.code, first.out + first.err).toBe(0);
  expect(first.out).toContain("Paused after part 1 of 3");
  const one = undoId(first.out);
  expect(states(one).at(-1)).toEqual(["paused", "review"]);
  expect(work).toHaveLength(5);
  expect(new Set(work.map((about) => about.split("/")[1]))).toEqual(new Set(["L0"]));
  idle();

  const second = await rig(build, io);
  expect(second.code, second.out + second.err).toBe(1);
  expect(second.out).toContain("Failed node:subnets-and-routing/L1");
  expect(second.out).toContain(`asked for ${page}: It explains the routing order.`);
  expect(second.out).not.toContain("Skipped");
  const two = undoId(second.out);
  expect(states(two)).toEqual([
    ["running", undefined],
    ["waiting", "usage_limit"],
    ["running", undefined],
    ["finished", "incomplete"],
  ]);
  expect(time.sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(180_000);
  expect(ofType(events(two), "part_end").map((e) => [e.part, e.status])).toEqual([
    ["l1-networking", "interrupted"],
    ["l1-networking", "incomplete"],
    ["networking-bosses", "complete"],
  ]);
  idle();

  const status = await rig(["status", rigDir], io);
  expect(status.out).toContain("subnets-and-routing/L1 (failed)");
  expect(status.out).toContain(`asked for ${page}`);

  const third = await rig(build, io);
  expect(third.code, third.out + third.err).toBe(0);
  expect(third.out).toContain("Every part is done");
  const three = undoId(third.out);
  expect(ofType(events(three), "build_plan")[0]?.continues).toBe(two);
  expect(states(three).at(-1)).toEqual(["finished", "complete"]);
  expect(work.slice(-2)).toEqual(["challenge", "subnets-and-routing/L1"]);
  expect((await rig(["status", rigDir], io)).out).not.toContain("Not written by");
  idle();

  const lesson = (node: string, level: string) =>
    existsSync(join(rigDir, "nodes", node, `${level}.md`));
  const undone = await rig(["revert", three], io);
  expect(undone.code, undone.out + undone.err).toBe(0);
  expect(undone.out).toContain(`rig revert ${two}`);
  expect(lesson("subnets-and-routing", "L1")).toBe(false);
  expect(lesson("vpc-basics", "L1")).toBe(true);
  idle();
  const before = await rig(["revert", two], io);
  expect(before.code, before.out + before.err).toBe(0);
  expect(before.out).toContain(`rig revert ${one}`);
  expect(lesson("vpc-basics", "L1")).toBe(false);
  expect(lesson("vpc-basics", "L0")).toBe(true);
  expect(readFileSync(join(rigDir, "curriculum.yaml"), "utf8")).toContain("status: approved");
  expect(await repo.git("status", "--porcelain")).toBe("");
  idle();
}, 180000);
