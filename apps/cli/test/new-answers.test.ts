// @module-tag git
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type NewAnswersFile, parseJobLog } from "@learn-rig/contract";
import { newRigWorkDir } from "@learn-rig/contract/node";
import { AgentPreflightError, createScriptedAdapter } from "@learn-rig/runner";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { design } from "../../../packages/runner/test/helpers/designer.js";
import {
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../../../packages/runner/test/helpers/test-ops.js";
import {
  fakeWeb,
  goodPages,
  isNotesRun,
  matchNotes,
  propose,
  topicsIn,
} from "../../../packages/runner/test/helpers/web.js";
import { isolatedGitEnv } from "./helpers/git-rig.js";
import { type IoOptions, rig, tempDir } from "./helpers/io.js";

const JOB = "01K0000000000000000000000A";
const REFERENCES = ["https://one.example.org/course", "https://two.example.com/contents"];
const ANSWERS = {
  topic: "TOPIC-MARKER",
  goal: "GOAL-MARKER",
  prior: "PRIOR-MARKER",
  time: "TIME-MARKER",
  compare: "COMPARE-MARKER",
};

function setup(answers: Partial<NewAnswersFile> | string = ANSWERS) {
  const homedir = tempDir("learn-rig-home-");
  const home = join(homedir, "learn-rig");
  const env = isolatedGitEnv();
  const file = join(home, "creating", JOB, "answers.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof answers === "string" ? answers : JSON.stringify(answers));
  const web = fakeWeb();
  const seen = { fileThere: false, workspaces: [] as string[], interview: "" };
  const adapter = workspaceAgent((ws: Workspace) => {
    seen.fileThere ||= existsSync(file);
    seen.workspaces.push(ws.dir);
    if (existsSync(join(ws.dir, "interview.json"))) {
      seen.interview = ws.read("interview.json");
      for (const url of REFERENCES) web.open(ws, url);
      const references = REFERENCES.map((url) => ({ url, title: "Knots", why: "Its order." }));
      return design(ws, {
        files: { "research.json": JSON.stringify({ leftOut: [], references, questions: [] }) },
      });
    }
    if (isNotesRun(ws)) return matchNotes(ws);
    for (const { id } of topicsIn(ws)) propose(web, ws, id, goodPages(id));
    return [usageEvent(0.1)];
  });
  const dir = join(home, "rigs", "tea");
  const run = (args: readonly string[] = ["--git-init"], options: IoOptions = {}) =>
    rig(["new", "tea", `--answers=${file}`, `--job-id=${JOB}`, ...args], {
      homedir,
      env,
      services: { adapter, openWeb: web.env },
      ...options,
    });
  const log = () => {
    const path = join(home, "jobs", `${JOB}.jsonl`);
    return existsSync(path) ? parseJobLog(readFileSync(path, "utf8")).events : [];
  };
  const logs = () =>
    readdirSync(join(home, "jobs"))
      .map((name) => readFileSync(join(home, "jobs", name), "utf8"))
      .join("\n");
  const register = async (id: string, args: string[]) => {
    const added = await rig(["sources", "add", id, ...args], { homedir, env });
    expect(added.err).toBe("");
    expect(added.code).toBe(0);
  };
  return { homedir, home, env, file, adapter, web, dir, run, log, logs, seen, register };
}
const workDir = newRigWorkDir(tmpdir(), JOB);

describe("rig new --answers", { timeout: 60_000 }, () => {
  it("does what the matching flags do, and leaves no answer behind", async () => {
    const s = setup({
      ...ANSWERS,
      preferSites: ["docs.example.com"],
      avoidSites: ["bad.example.net"],
    });
    const result = await s.run();
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(s.seen.fileThere).toBe(false);
    expect(s.seen.workspaces.length).toBeGreaterThan(1);
    for (const dir of s.seen.workspaces) expect(dir.startsWith(workDir)).toBe(true);
    expect(existsSync(s.file)).toBe(false);
    expect(existsSync(workDir)).toBe(false);
    expect(s.log()[0]).toMatchObject({ type: "job_start", op: "new", origin: "shell" });
    expect(s.logs()).not.toMatch(/-MARKER|docs\.example\.com/);
    expect(result.out).not.toMatch(/(?:TOPIC|GOAL|PRIOR|TIME)-MARKER/);

    const flags = setup();
    const typed = await rig(
      [
        "new",
        "tea",
        "--git-init",
        ...Object.entries(ANSWERS).flatMap(([name, value]) => [`--${name}`, value]),
        ...["--web", "docs.example.com", "--avoid", "bad.example.net"],
      ],
      {
        homedir: flags.homedir,
        env: flags.env,
        services: { adapter: flags.adapter, openWeb: flags.web.env },
      },
    );
    expect(typed.code).toBe(0);
    expect(JSON.parse(flags.seen.interview)).toEqual(JSON.parse(s.seen.interview));
    const manifest = (dir: string) => {
      const { uuid: _uuid, ...rest } = parse(readFileSync(join(dir, "rig.yaml"), "utf8"));
      return rest;
    };
    expect(manifest(flags.dir)).toEqual(manifest(s.dir));
    expect(manifest(s.dir).learner).toMatchObject({ goal: "GOAL-MARKER", prior: "PRIOR-MARKER" });
  });

  it("uses a registered folder and server by id, and adds nothing to the registry", async () => {
    const s = setup({ ...ANSWERS, sources: ["my-notes", "docs"] });
    await s.register("my-notes", ["--local", tempDir("learn-rig-notes-")]);
    await s.register("docs", ["--mcp-command", "docs-server"]);
    const config = () => readFileSync(join(s.home, "config.json"), "utf8");
    const before = config();
    await s.run();
    expect(parse(readFileSync(join(s.dir, "rig.yaml"), "utf8")).sourcePolicy).toMatchObject({
      local: ["my-notes"],
      mcp: ["docs"],
    });
    expect(config()).toBe(before);
  });

  it.each([
    ["a missing field", JSON.stringify({ goal: "GOAL-MARKER" }), "topic"],
    ["an unknown key", JSON.stringify({ ...ANSWERS, dir: "PATH-MARKER" }), "dir"],
    ["no JSON", "{ GOAL-MARKER", "not valid YAML or JSON"],
  ])("refuses a file with %s without quoting it", async (_name, text, message) => {
    const s = setup(text);
    const result = await s.run();
    expect(result.code).toBe(2);
    expect(result.err).toContain(message);
    expect(result.out + result.err + s.logs()).not.toContain("-MARKER");
    expect(s.log()).toMatchObject([{ type: "job_problem", code: "answers_invalid" }]);
    expect(existsSync(s.file)).toBe(false);
    expect(existsSync(s.dir)).toBe(false);
  });

  it.each([
    [["--topic", "Tea"], "--topic"],
    [["--web", "a.example"], "--web"],
    [["--no-search"], "--search"],
  ])("can't be combined with %j, and keeps the file", async (args, flag) => {
    const s = setup();
    const result = await s.run(args);
    expect(result.code).toBe(2);
    expect(result.err).toContain(flag);
    expect(existsSync(s.file)).toBe(true);
  });

  it("needs a job id, which becomes part of a path", async () => {
    const s = setup();
    for (const args of [[], ["--job-id=../../x"]]) {
      const result = await rig(["new", "tea", `--answers=${s.file}`, ...args], {
        homedir: s.homedir,
        env: s.env,
      });
      expect(result.code).toBe(2);
      expect(result.err).toContain("--job-id");
    }
  });

  it.each(["agent_missing", "agent_unsupported"] as const)(
    "%s: creates nothing and says why",
    async (code) => {
      const s = setup();
      const adapter = createScriptedAdapter({
        script: [],
        preflightError: new AgentPreflightError(code, "no usable agent"),
      });
      const result = await s.run(["--git-init"], { services: { adapter } });
      expect(result.code).toBe(3);
      expect(result.err).toContain("no usable agent");
      expect(s.log()).toMatchObject([{ type: "job_problem", code }]);
      expect(s.log()).toHaveLength(1);
      expect(existsSync(s.dir)).toBe(false);
      expect(existsSync(s.file)).toBe(false);
      expect(existsSync(workDir)).toBe(false);
    },
  );

  it("names a source that is gone, a page that can't be read, and a site used both ways", async () => {
    const gone = setup({ ...ANSWERS, sources: ["my-notes"] });
    expect((await gone.run()).code).toBe(3);
    expect(gone.log()).toMatchObject([{ code: "source_missing", items: ["my-notes"] }]);

    const page = "https://docs.example.com/start";
    const unread = setup({ ...ANSWERS, startPages: [page] });
    const fetch = async () => new Response("missing", { status: 404 });
    const services = { adapter: unread.adapter, openWeb: unread.web.env, fetch };
    expect((await unread.run(["--git-init"], { services })).code).toBe(2);
    expect(unread.log()).toMatchObject([{ code: "page_unreadable", items: [page] }]);

    const both = setup({ ...ANSWERS, preferSites: ["a.example"], avoidSites: ["a.example"] });
    expect((await both.run()).code).toBe(2);
    expect(both.log()).toMatchObject([{ code: "answers_invalid" }]);
  });

  it("names problems with the folder and with Git", async () => {
    const taken = setup();
    mkdirSync(taken.dir, { recursive: true });
    writeFileSync(join(taken.dir, "notes.txt"), "mine");
    expect((await taken.run()).code).toBe(2);
    expect(taken.log()).toMatchObject([{ code: "folder_taken" }]);
    expect(readdirSync(taken.dir)).toEqual(["notes.txt"]);

    const consent = setup();
    expect((await consent.run([])).code).toBe(3);
    expect(consent.log()).toMatchObject([{ code: "git_consent" }]);

    const nobody = setup();
    const config = join(tempDir(), "gitconfig");
    writeFileSync(config, "[user]\n\tuseConfigOnly = true\n");
    const env = { ...nobody.env, GIT_CONFIG_GLOBAL: config };
    expect((await nobody.run(["--git-init"], { env })).code).toBe(3);
    expect(nobody.log()).toMatchObject([{ code: "git_identity" }]);
  });

  it("a failure nobody expected is `internal`, without its text", async () => {
    const s = setup();
    const adapter = createScriptedAdapter({
      script: [],
      preflightError: new Error("GOAL-MARKER leaked"),
    });
    expect((await s.run(["--git-init"], { services: { adapter } })).code).not.toBe(0);
    expect(s.log()).toEqual([
      expect.not.objectContaining({ items: expect.anything(), message: expect.anything() }),
    ]);
    expect(s.log()).toMatchObject([{ type: "job_problem", code: "internal" }]);
  });

  it("cleans up after a failed outline and after a stop", async () => {
    const failed = setup();
    const adapter = workspaceAgent(() => [usageEvent(0.1)]);
    const services = { adapter, openWeb: failed.web.env };
    expect((await failed.run(["--git-init"], { services })).code).toBe(1);
    expect(existsSync(failed.dir)).toBe(false);
    expect(existsSync(workDir)).toBe(false);
    expect(failed.log().map(({ type }) => type)).toEqual(["job_start", "job_end"]);

    const stopped = setup();
    const controller = new AbortController();
    const stopping = workspaceAgent(() => {
      controller.abort();
      return [usageEvent(0.1)];
    });
    const result = await stopped.run(["--git-init"], {
      services: { adapter: stopping, openWeb: stopped.web.env },
      signal: controller.signal,
    });
    expect(result.code).toBe(1);
    expect(stopped.log().at(-1)).toMatchObject({ type: "job_end", status: "cancelled" });
    expect(existsSync(stopped.dir)).toBe(false);
    expect(existsSync(workDir)).toBe(false);
  });

  it("one limit covers the outline and the research, and keeps what was finished", async () => {
    const s = setup();
    // The outline alone uses all of it.
    const result = await s.run(["--git-init", "--max-total-usd=0.2", "--concurrency=1"]);
    expect(result.code).toBe(1);
    expect(existsSync(join(s.dir, "curriculum.yaml"))).toBe(true);
    const events = parseJobLog(s.logs()).events;
    const ends = events.filter((event) => event.type === "task_end");
    expect(ends.some(({ error }) => error?.code === "budget_exceeded")).toBe(true);
    for (const spec of s.adapter.calls) expect(spec.maxBudgetUsd).toBeLessThanOrEqual(0.2);
    expect((await setup().run(["--max-total-usd=0"])).code).toBe(2);
  });

  it("isn't in the help", async () => {
    const help = await rig(["new", "--help"], { homedir: tempDir() });
    expect(help.out).not.toContain("--answers");
    expect(help.out).toContain("--max-total-usd");
  });
});
