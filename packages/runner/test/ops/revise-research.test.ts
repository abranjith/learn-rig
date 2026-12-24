// @module-tag git
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, type Rig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type CourseOptions,
  courseFiles,
  plannedPage,
} from "../../../contract/test/helpers/course.js";
import type { AgentEventDraft } from "../../src/agent/types.js";
import { type ReviseReport, reviseOp } from "../../src/ops/revise.js";
import { runJob } from "../../src/pipeline/job.js";
import { SKILLS_DIR } from "../../src/skills/load.js";
import { makeCourseRepo } from "../helpers/course-repo.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  notesRegistry,
  testEnv,
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../helpers/test-ops.js";
import { fakeWeb } from "../helpers/web.js";

/** `revise` on a proposed plan with the open web (FEAT-025). */

let temp: TempRig;
let dirs: JobDirs;
let web: ReturnType<typeof fakeWeb>;
beforeEach(async () => {
  dirs = await makeJobDirs();
  web = fakeWeb();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const PAGES = { water: ["https://www.example.org/water"], seeds: ["https://www.example.com/s"] };
const PRIVATE = {
  ...plannedPage("https://unused.example.org/", "secret-id"),
  via: { type: "local", source: "coaching-notes", path: "SECRET-PATH.md" },
  title: "SECRET-TITLE",
  why: "SECRET-REASON",
};

/** A proposed course; with `own`, a topic also has a source from the learner's folder. */
async function start(options: CourseOptions = {}, own = false): Promise<void> {
  const settings = { planned: PAGES, ...options };
  if (!own) {
    temp = await makeCourseRepo(settings);
    return;
  }
  const manifest = JSON.parse(courseFiles(settings)["rig.yaml"] as string);
  manifest.sourcePolicy.local = ["coaching-notes"];
  temp = await makeCourseRepo(settings, {
    "rig.yaml": JSON.stringify(manifest),
    "nodes/soil/sources.yaml": JSON.stringify({
      records: [],
      planned: [PRIVATE, plannedPage("https://www.example.org/soil", "page")],
    }),
  });
}

function revise(act: (ws: Workspace) => void, args: Record<string, unknown> = {}) {
  const adapter = workspaceAgent((ws): AgentEventDraft[] => {
    act(ws);
    return [usageEvent(0.1)];
  });
  const env = testEnv(temp, dirs, {
    adapter,
    skillsDir: SKILLS_DIR,
    registry: notesRegistry(dirs),
    ...web.env,
  });
  return runJob(reviseOp, temp.rigDir, { note: "Change it.", ...args }, {}, env).then((result) => ({
    ...result,
    adapter,
    requested: (result.planReport as ReviseReport | undefined)?.requested,
    notes: result.tasks[0]?.notes ?? [],
  }));
}
async function rig(): Promise<Rig> {
  const loaded = await loadRig(await createFsReader(temp.rigDir));
  if (loaded.rig === undefined) throw new Error("the course does not load");
  expect(validateRig(loaded.rig).filter((d) => d.severity === "error")).toEqual([]);
  return loaded.rig;
}
const edit = (ws: Workspace, path: string, change: (value: never) => void) => {
  const value = JSON.parse(ws.read(path));
  change(value as never);
  ws.write(path, JSON.stringify(value));
};
type Outline = { tracks: { nodes: { id: string; title: string }[] }[] };
type Notes = {
  avoid: string[];
  questions: string[];
  leftOut: object[];
  references: { url: string; title?: string; why: string }[];
};
const retitle = (ws: Workspace) =>
  edit(ws, "curriculum.yaml", (outline: Outline) => {
    (outline.tracks[0] as Outline["tracks"][number]).nodes[1] = {
      ...(outline.tracks[0]?.nodes[1] as { id: string; title: string }),
      title: "Good soil",
    };
  });
const request = (ws: Workspace, topics: unknown) =>
  ws.write("research-requests.json", JSON.stringify({ topics }));
const file = (path: string) => join(temp.rigDir, path);

describe("revise with the open web", { timeout: 90_000 }, () => {
  it("shows the public draft and its planned pages", async () => {
    await start(
      {
        domains: ["www.example.org"],
        startPages: ["https://www.example.org/start"],
        avoid: ["bad.example.net"],
      },
      false,
    );
    let seen = "";
    const result = await revise((ws) => {
      for (const entry of readdirSync(ws.dir, { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) seen += readFileSync(join(entry.parentPath, entry.name), "utf8");
      }
      seen += JSON.stringify(ws.spec);
      const { topics } = JSON.parse(ws.read("current-sources.json"));
      expect(topics.map(({ id }: { id: string }) => id)).not.toContain("roots-boss");
      expect(ws.read("start-pages.md")).toContain("https://www.example.org/start");
      expect(JSON.parse(ws.read("interview.json"))).toMatchObject({ research: true });
      expect(JSON.parse(ws.read("research.json")).avoid).toEqual(["bad.example.net"]);
      retitle(ws);
    });
    expect(result.status).toBe("succeeded");
    expect(seen).not.toMatch(/SECRET-|secret-id|coaching-notes/);
    expect(result.adapter.calls[0]?.profile).toMatchObject({
      web: { open: true, search: true },
      localSources: [],
      mcpServers: [],
    });
  });

  it("refuses to stage a private draft for an open run", async () => {
    await start({}, true);
    await expect(revise(retitle)).rejects.toThrow(/no-research/);
  });

  it("keeps private sources when editing a closed draft", async () => {
    await start({}, true);
    const result = await revise(
      (ws) => {
        ws.write("rig.yaml", ws.read("rig.yaml").replace("A small garden", "A herb garden"));
      },
      { noResearch: true },
    );
    expect(result.status).toBe("succeeded");
    const { manifest } = await rig();
    expect(manifest.title).toBe("A herb garden");
    expect(manifest.sourcePolicy.local).toEqual(["coaching-notes"]);
  });

  it("--no-research and approved courses keep the learner's sources, without the open web", async () => {
    await start({}, true);
    const closed = await revise(retitle, { noResearch: true });
    expect(closed.status).toBe("succeeded");
    expect(closed.requested).toBeUndefined();
    const { profile, pageTool } = closed.adapter.calls[0] ?? {};
    expect(profile?.web).toMatchObject({ open: false, search: false, fetchDomains: [] });
    expect(profile?.localSources).toHaveLength(1);
    expect(pageTool).toBeUndefined();
    expect((await rig()).manifest.citations).toBe("optional");
    // The files of the open run mean nothing here.
    const refused = await revise((ws) => request(ws, ["soil"]), { noResearch: true });
    expect(JSON.stringify(refused.tasks)).toContain("write.outside-scope");
  });

  it("makes citations required and raises an old range, and says nothing twice", async () => {
    await start({ contract: "^1.0.0", planned: {} });
    expect((await revise(() => {})).status).toBe("succeeded");
    expect((await rig()).manifest).toMatchObject({ contract: "^1.3.0", citations: "required" });
    const again = await revise(() => {});
    expect(again.status).not.toBe("failed");
    expect(again.commits).toBe(0);
    expect(existsSync(file("research.yaml"))).toBe(false);
  });
});

it.each([
  ["spanish-mini", false, "^1.3.0"],
  ["swimming-mini", true, "^1.0.0"],
] as const)(
  "%s keeps its citation rule for existing lessons",
  { timeout: 60_000 },
  async (fixture, noResearch, contract) => {
    temp = await makeTempRig(fixture);
    const curriculum = readFileSync(file("curriculum.yaml"), "utf8");
    writeFileSync(
      file("curriculum.yaml"),
      curriculum.replace("status: approved", "status: proposed"),
    );
    const manifest = readFileSync(file("rig.yaml"), "utf8");
    writeFileSync(file("rig.yaml"), manifest.replace("citations: required", "citations: optional"));
    await temp.git("commit", "-qam", "propose");
    expect((await revise(() => {}, { noResearch })).status).toBe("succeeded");
    expect((await rig()).manifest).toMatchObject({ contract, citations: "optional" });
  },
);

describe("topics to research", { timeout: 90_000 }, () => {
  it("reports the topics by the ids they end up with, each once", async () => {
    await start();
    const result = await revise((ws) => {
      edit(ws, "curriculum.yaml", (outline: Outline) => {
        outline.tracks[0]?.nodes.splice(1, 0, {
          id: "Green Manure",
          title: "Green manure",
          summary: "Plants that feed the soil.",
        } as never);
      });
      request(ws, ["water", "Green Manure", "water"]);
    });
    expect(result.status).toBe("succeeded");
    expect(result.requested).toEqual(["water", "green-manure"]);
  });

  it("names nothing when the note is not about sources", async () => {
    await start();
    expect((await revise(retitle)).requested).toEqual([]);
  });

  it.each([
    ["an unknown topic", { topics: ["nowhere"] }, "`nowhere` is not a topic"],
    ["a challenge", { topics: ["roots-boss"] }, "`roots-boss` is not a topic"],
    ["another field", { topics: ["soil"], url: "https://x.example.org" }, "and nothing else"],
    ["a file that is no JSON", "soil", "and nothing else"],
  ])("sends %s back to the agent", async (_name, wrong, message) => {
    await start();
    const result = await revise((ws) => {
      if (ws.call === 0) {
        ws.write(
          "research-requests.json",
          typeof wrong === "string" ? wrong : JSON.stringify(wrong),
        );
      } else {
        request(ws, ["soil"]);
      }
    });
    expect(result.adapter.calls[1]?.prompt).toContain(message);
    expect(result.adapter.calls[1]?.prompt).toContain("designer.requests.invalid");
    expect(result.requested).toEqual(["soil"]);
  });
});

describe("the research notes", { timeout: 90_000 }, () => {
  const NOTES = {
    leftOut: [{ title: "Trees", why: "They need room." }],
    references: [
      {
        url: "https://www.example.org/course",
        title: "A course",
        why: "It orders the topics.",
        openedAt: "2026-12-20T10:00:00.000Z",
      },
    ],
    avoid: ["bad.example.net"],
    questions: ["Pots or beds?"],
  };
  const withNotes = (options: CourseOptions = {}) =>
    start({ ...options, files: { "research.yaml": JSON.stringify(NOTES) } });

  it("takes changed questions and a new page it opened, and keeps the rest", async () => {
    await withNotes();
    const result = await revise((ws) => {
      web.open(ws, "https://one.example.org/beds");
      edit(ws, "research.json", (notes: Notes) => {
        notes.questions = ["Sun or shade?"];
        notes.references.push(
          { url: "https://one.example.org/beds", why: "It covers beds." },
          { url: "https://one.example.org/invented", why: "Never opened." },
        );
      });
    });
    expect(result.status).toBe("succeeded");
    const { research } = await rig();
    expect(research?.questions).toEqual(["Sun or shade?"]);
    expect(research?.leftOut).toEqual(NOTES.leftOut);
    expect(research?.references[0]).toEqual(NOTES.references[0]);
    expect(research?.references.map(({ url }) => url)).toEqual([
      "https://www.example.org/course",
      "https://one.example.org/beds",
    ]);
    expect(result.notes.join("\n")).toContain(
      "Not added to the references: https://one.example.org/invented",
    );
    expect(web.checked).toEqual(["https://one.example.org/beds"]);
  });

  it("puts a removed blocked site back", async () => {
    await withNotes();
    const result = await revise((ws) =>
      edit(ws, "research.json", (notes: Notes) => {
        notes.avoid = [];
        notes.questions = [];
      }),
    );
    expect(result.status).toBe("succeeded");
    expect((await rig()).research).toMatchObject({ avoid: ["bad.example.net"], questions: [] });
  });

  it("blocks a site the note names, with everything that used it", async () => {
    await withNotes({ domains: ["www.example.org", "example.com"] });
    const result = await revise((ws) => {
      edit(ws, "research.json", (notes: Notes) => {
        notes.avoid.push("https://www.example.org/water");
      });
      edit(ws, "curriculum.yaml", (outline: Outline) => {
        const node = outline.tracks[0]?.nodes[2] as { id: string };
        expect(node.id).toBe("water");
        node.id = "rain";
        const seeds = outline.tracks[0]?.nodes[3] as unknown as { requires: string[] };
        seeds.requires = ["rain", "soil"];
      });
      ws.write("renames.json", '[{ "from": "water", "to": "rain" }]');
    });
    expect(result.status).toBe("succeeded");
    const after = await rig();
    expect(after.research?.avoid).toEqual(["bad.example.net", "www.example.org"]);
    expect(after.manifest.sourcePolicy.web.domains).toEqual(["example.com"]);
    expect(after.content.get("rain")?.planned ?? []).toEqual([]);
    expect(after.content.get("seeds")?.planned).toHaveLength(1);
    expect(result.notes.join("\n")).toContain("Blocked www.example.org and every site below it.");
  });

  it.each([
    ["a site that is no site", { avoid: ["not a site"] }, "designer.avoid.invalid"],
    ["notes in the wrong form", { questions: "one" }, "designer.research.invalid"],
  ])("sends %s back to the agent", async (_name, wrong, code) => {
    await withNotes();
    const result = await revise((ws) => {
      if (ws.call === 0) ws.write("research.json", JSON.stringify(wrong));
    });
    expect(result.adapter.calls[1]?.prompt).toContain(code);
    expect((await rig()).research).toMatchObject({ questions: NOTES.questions });
  });
});
