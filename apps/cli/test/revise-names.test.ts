// @module-tag git
import { describe, expect, it } from "vitest";
import type { Prompter } from "../src/prompts.js";
import {
  agent,
  call,
  course,
  freshCourse,
  repo,
  revise,
  start,
  web,
} from "./helpers/update-course.js";

freshCourse();

describe("the names a search may use", { timeout: 90_000 }, () => {
  const MISSING =
    /web research needs your agreement to share names from this rig; add --share-names (sha256:[0-9a-f]{64}), or use --no-research to work only with the rig's own sources/;

  it("without a terminal: names them, then runs with the digest it printed", async () => {
    await start({ notes: true });
    const scripted = agent();
    const refused = await revise(scripted, "Add compost.");
    expect(refused.code).toBe(3);
    const digest = MISSING.exec(refused.err)?.[1] ?? "";
    expect(refused.err).toContain("Topic water   (topic, water)");
    expect(refused.err).toContain(
      `rig revise ${repo.rigDir} "Add compost." --share-names ${digest}`,
    );
    expect(scripted.runs).toEqual([]);

    const result = await revise(scripted, "Add compost.", "--share-names", digest);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(scripted.kinds()).toEqual(["outline", "web", "notes"]);
  });

  it("refuses names that changed, and an id that isn't one", async () => {
    await start({ notes: true });
    const scripted = agent();
    const old = `sha256:${"0".repeat(64)}`;
    const changed = await revise(scripted, "Add compost.", "--share-names", old);
    expect(changed.code).toBe(3);
    expect(changed.err).toContain(
      "the names in this rig changed since you agreed to share them; run the command again",
    );
    const unknown = await revise(scripted, "Add compost.", "--keep-private", "watr");
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('"watr"');
    expect(scripted.runs).toEqual([]);
  });

  it("in a terminal: an unticked name never reaches the web runs", async () => {
    await start({ notes: true });
    const asked: { message: string; ticked: number; of: number }[] = [];
    const prompter: Prompter = {
      confirm: async (_message, options) => options.default,
      input: async () => "",
      password: async () => "",
      async checkbox(message, choices) {
        asked.push({
          message,
          ticked: choices.filter(({ checked }) => checked).length,
          of: choices.length,
        });
        return choices.filter(({ name }) => !name.startsWith("Topic water")).map((c) => c.value);
      },
    };
    const scripted = agent();
    const result = await call(
      ["revise", repo.rigDir, "--deepen", "roots", "--to", "L1"],
      scripted,
      prompter,
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    // The course, three depths, one chapter and the three topics that go deeper.
    expect(asked).toEqual([{ message: "Names to share for this search", ticked: 8, of: 8 }]);
    expect(result.out).toContain(
      "This rig uses your own notes or tools, so its names may have come from them.",
    );
    const [search, notes] = scripted.runs;
    expect(search).toMatchObject({ kind: "web", topics: 2 });
    expect(search?.text).not.toContain("Topic water");
    expect(notes).toMatchObject({ kind: "notes", topics: 3 });
  });
});

describe("rig author outside the plan", { timeout: 60_000 }, () => {
  it("still runs, and names the better way", async () => {
    await start();
    const args = ["author", repo.rigDir, "--level", "L1", "--node", "soil", "--dry-run"];
    const result = await call(args);
    expect(result.err).toContain(
      `note: no part of this rig covers Practice for Chapter roots; \`rig revise ${repo.rigDir} --deepen roots\` would research and plan it first`,
    );
    const covered = await call([
      "author",
      repo.rigDir,
      "--level",
      "L0",
      "--node",
      "soil",
      "--dry-run",
    ]);
    expect(covered.err).not.toContain("no part of this rig");
  });
});
