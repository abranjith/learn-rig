// @module-tag git
import { describe, expect, it } from "vitest";
import { usageEvent } from "../../../packages/runner/test/helpers/test-ops.js";
import { rig } from "./helpers/io.js";
import {
  agent,
  COMPOST,
  call,
  freshCourse,
  home,
  logs,
  nothingFound,
  pending,
  RAISED,
  repo,
  revise,
  start,
  tree,
  web,
} from "./helpers/update-course.js";

/** `rig revise` on an approved course: one parent job that prepares changes (FEAT-030). */

freshCourse();

describe("rig revise on an approved course", { timeout: 90_000 }, () => {
  it("raises the range, plans, finds sources and undoes it all in one commit", async () => {
    await start();
    const before = await tree();
    const scripted = agent();
    const result = await revise(scripted, "Add a topic on compost.");
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(scripted.kinds()).toEqual(["outline", "web"]);
    expect(result.out.split(RAISED)).toHaveLength(2);
    expect(result.out).toContain("Your note, goal and prior knowledge may appear in web searches.");
    expect(result.out).toContain('You asked: "Add a topic on compost."');
    expect(result.out).toContain("Adds 1 topic, 1 lesson and 0 challenges");
    expect(result.out).toContain("+ Compost (compost): Overview");
    expect(result.out).toContain("Changes are ready. Nothing in the rig has changed yet.");
    expect(result.out).toContain(
      `Next: \`rig approve ${repo.rigDir}\` to apply them, \`rig revise ${repo.rigDir} "<note>"\` to change them, or \`rig plan edit ${repo.rigDir} --discard-changes\` to drop them.`,
    );
    const set = await pending();
    expect(set?.sources?.map(({ node, planned }) => [node, planned.length])).toEqual([
      ["compost", 2],
    ]);

    const [parent, ...children] = logs();
    for (const start of [parent, ...children]) expect(start?.args).not.toHaveProperty("note");
    expect(parent).toMatchObject({ op: "revise" });
    expect(children.map((event) => [event?.op, event?.parent])).toEqual([
      ["plan-edit", parent?.jobId],
      ["revise", parent?.jobId],
      ["research", parent?.jobId],
    ]);

    const plan = await call(["plan", repo.rigDir]);
    expect(plan.out).toContain("+ Compost (compost): Overview");
    const json = JSON.parse((await call(["plan", repo.rigDir, "--json"])).out);
    expect(json.update.size.topics).toBe(1);

    const commits = Number(await repo.git("rev-list", "--count", "HEAD"));
    expect(result.out).toContain(`rig revert ${parent?.jobId}`);
    expect((await call(["revert", parent?.jobId as string])).code).toBe(0);
    expect(await tree()).toBe(before);
    expect(Number(await repo.git("rev-list", "--count", "HEAD"))).toBe(commits + 1);
  });

  it("goes deeper without an outline run, then again without raising the range", async () => {
    await start();
    const first = agent();
    const result = await revise(first, "--deepen", "stems");
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(first.kinds()).toEqual(["web"]);
    expect(result.out).toContain("Chapter and topic titles may appear in web searches.");
    // The next depth no part covers: L1 is planned already.
    expect(result.out).toContain("Chapter: Chapter stems");
    expect(result.out).toContain("adds Mastery");
    expect((await pending())?.note).toBe("Go deeper: Chapter stems");

    const second = agent();
    const again = await revise(second, "--deepen", "roots", "--to", "L1");
    expect(again.code).toBe(0);
    expect(again.out).not.toContain(RAISED);
    // Only the new chapter's topics need sources now.
    expect(second.runs).toMatchObject([{ kind: "web", topics: 3 }]);
    const depths = (await pending())?.changes.flatMap((change) =>
      change.type === "add-phase" ? [[change.phase.args.level, change.phase.args.tracks]] : [],
    );
    expect(depths).toEqual([
      ["L1", ["roots"]],
      ["L2", ["stems"]],
    ]);
  });

  it("takes a note and chapters together", async () => {
    await start();
    const scripted = agent();
    const result = await revise(scripted, "Add compost.", "--deepen", "fruit");
    expect(result.err).toBe("");
    expect(scripted.kinds()).toEqual(["outline", "web", "web"]);
    const set = await pending();
    expect(set?.note).toBe("Add compost.");
    expect(set?.changes.map(({ type }) => type)).toEqual(["add", "add-phase"]);
  });

  it("refuses what it can't do before anything runs", async () => {
    const all = [0, 1, 2].map((n) => ({
      id: `l${n}`,
      title: `Depth ${n}`,
      op: "author",
      args: { level: `L${n}` },
    }));
    await start({ parts: all });
    const head = await repo.git("rev-parse", "HEAD");
    const scripted = agent();
    const refused = async (message: string, ...args: string[]) => {
      const result = await revise(scripted, ...args);
      expect(result.err).toContain(message);
      expect(result.code).toBe(2);
    };
    await refused("Chapter roots already has every depth this course offers", "--deepen", "roots");
    await refused('There is no chapter "nope"', "--deepen", "nope");
    await refused("--to needs --deepen", "More.", "--to", "L1");
    await refused("say what to change");
    await refused("the note must not be empty", "  ");
    expect(scripted.runs).toEqual([]);
    expect(await repo.git("rev-parse", "HEAD")).toBe(head);
  });

  it("a proposed plan takes only a note", async () => {
    await start({ status: "proposed" });
    const scripted = agent();
    for (const flags of [
      ["--deepen", "roots"],
      ["Note", "--share-names", `sha256:${"0".repeat(64)}`],
      ["Note", "--keep-private", "roots"],
    ]) {
      const result = await revise(scripted, ...flags);
      expect(result.code).toBe(2);
      expect(result.err).toContain("is for a rig that is already approved");
    }
    expect(scripted.runs).toEqual([]);
  });

  it("a failed outline ends the run without changes", async () => {
    await start();
    const scripted = agent("changes: []\n");
    const result = await revise(scripted, "Add compost.");
    expect(result.code).toBe(1);
    expect(new Set(scripted.kinds())).toEqual(new Set(["outline"]));
    expect(await pending()).toBeUndefined();
  });

  it("a failed chapter keeps the changes and names the command that goes on", async () => {
    await start();
    const scripted = agent(COMPOST, nothingFound);
    const result = await revise(scripted, "Add compost.");
    expect(result.code).toBe(1);
    expect((await pending())?.sources).toEqual([]);
    expect(result.out).toContain("No source found for Compost (compost).");
    const again = `rig research ${repo.rigDir} --pending --track roots`;
    expect(result.err).toContain(`No sources yet for: Chapter roots. Try again with \`${again}\`.`);

    const retry = agent();
    const found = await call(["research", repo.rigDir, "--pending", "--track", "roots"], retry);
    expect(found.err).toBe("");
    expect(found.code).toBe(0);
    expect(retry.kinds()).toEqual(["web"]);
    expect(found.out).toContain("Changes are ready.");
    expect((await pending())?.sources?.map(({ node }) => node)).toEqual(["compost"]);
    const nothing = await call(["research", repo.rigDir, "--pending"], retry);
    expect(nothing.out).toContain("Every topic has sources.");
  });

  it("--no-research is one closed agent job that asks nothing", async () => {
    await start({ notes: true, contract: "^1.4.0" });
    const scripted = agent(COMPOST.replace("track: c1", "track: roots"));
    const result = await revise(scripted, "Add compost.", "--no-research");
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(scripted.kinds()).toEqual(["closed"]);
    expect(result.out).not.toContain("web searches");
    expect(await pending()).not.toHaveProperty("sources");
    expect(logs().map((event) => event?.op)).toEqual(["revise", "revise"]);
  });

  it("--dry-run names the steps and the spending limit, and starts nothing", async () => {
    await start({ notes: true });
    const head = await repo.git("rev-parse", "HEAD");
    const scripted = agent();
    const result = await revise(scripted, "Add compost.", "--deepen", "roots", "--dry-run");
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("1. update the rig to Rig Contract 1.4");
    expect(result.out).toContain("2. work out the changes with web research, up to $3.00");
    expect(result.out).toContain("3. plan deeper lessons for roots");
    expect(result.out).toContain("up to $3.00 for each chapter");
    expect(result.out).toContain("Topic soil   (topic, soil)");
    expect(scripted.runs).toEqual([]);
    expect(await repo.git("rev-parse", "HEAD")).toBe(head);
  });

  it("--json prints the parent, its jobs and the update", async () => {
    await start();
    const result = await revise(agent(), "Add compost.", "--json");
    const json = JSON.parse(result.out);
    expect(json).toMatchObject({ op: "revise", status: "succeeded", exitCode: 0 });
    expect(json.jobs).toHaveLength(3);
    expect(json.update.chapters[0].topics[0].id).toBe("compost");
  });

  it("the user's stop keeps the finished steps", async () => {
    await start();
    const stop = new AbortController();
    const scripted = agent(COMPOST, () => {
      stop.abort();
      return [usageEvent(0.1)];
    });
    const result = await rig(["revise", repo.rigDir, "Add compost."], {
      env: repo.env as Record<string, string>,
      homedir: home,
      signal: stop.signal,
      services: { adapter: scripted.adapter, openWeb: web.env },
    });
    expect(result.code).toBe(1);
    expect((await pending())?.changes.map(({ type }) => type)).toEqual(["add"]);
    expect(await repo.git("status", "--porcelain")).toBe("");
  });

  it("the note is not in the program's own log", async () => {
    await start();
    const result = await rig(["revise", repo.rigDir, "Zebra stripes."], {
      env: { ...(repo.env as Record<string, string>), RIG_LOG_LEVEL: "info" },
      homedir: home,
      services: { adapter: agent().adapter, openWeb: web.env },
    });
    expect(result.code).toBe(0);
    expect(result.err).not.toContain("Zebra");
  });
});
