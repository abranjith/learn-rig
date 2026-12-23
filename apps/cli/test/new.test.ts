// @module-tag git
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createScriptedAdapter, type ScriptedAdapter } from "@learn-rig/runner";
import { execa } from "execa";
import { describe, expect, it } from "vitest";
import { parse, parseDocument } from "yaml";
import type { Prompter } from "../src/prompts.js";
import { isolatedGitEnv } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

const PROFILE = {
  title: "Knots for beginners",
  levels: [
    { label: "Overview", guidance: "The core idea.", wordBudget: 250 },
    { label: "Practice", guidance: "Step by step.", wordBudget: 600 },
  ],
  mentor: { name: "Rowan", voice: "Patient and brief." },
  boss: { flavor: "Tie each knot from memory." },
  phases: [{ id: "l0-all", title: "Overview of every topic", op: "author", args: { level: "L0" } }],
};

const CURRICULUM = [
  "status: proposed",
  "tracks:",
  "  - id: basics",
  "    title: Basics",
  "    nodes:",
  "      - { id: basics-overview, title: Basics at a glance, role: overview }",
  "      - { id: overhand, title: The overhand knot, summary: The simplest stopper knot. }",
  "      - { id: basics-boss, title: Basics review, role: boss }",
  "",
].join("\n");

/** A scripted Designer: completes the staged skeleton and writes a topic list. */
function designer(options: { readonly bad?: boolean } = {}): ScriptedAdapter {
  return createScriptedAdapter({
    script: (spec) => {
      const dir = spec.profile.workspace;
      const doc = parseDocument(readFileSync(join(dir, "rig.yaml"), "utf8"));
      for (const [key, value] of Object.entries(PROFILE)) {
        doc.set(key, value);
      }
      doc.setIn(["learner", "persona"], "A curious beginner.");
      writeFileSync(join(dir, "rig.yaml"), doc.toString());
      writeFileSync(
        join(dir, "curriculum.yaml"),
        options.bad === true ? CURRICULUM.replace("role: boss", "role: concept") : CURRICULUM,
      );
      writeFileSync(
        join(dir, "notes.json"),
        JSON.stringify({ suggestedDomains: [], questions: ["Reading or hands-on?"] }),
      );
      return [
        {
          type: "usage",
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0.01,
        },
      ];
    },
  });
}

/** A terminal user with scripted answers; records every question asked. */
function user(answers: {
  readonly confirm?: (message: string) => boolean;
  readonly input?: (message: string) => string;
}): Prompter & { readonly asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    confirm: async (message, options) => {
      asked.push(message);
      return answers.confirm?.(message) ?? options.default;
    },
    input: async (message, options) => {
      asked.push(message);
      return answers.input?.(message) ?? options?.default ?? "";
    },
    password: async (message) => {
      asked.push(message);
      return "secret";
    },
    checkbox: async (message) => {
      asked.push(message);
      return [];
    },
  };
}

/** A fresh home (its library is outside any repository) and an isolated git. */
function setup() {
  const homedir = tempDir("learn-rig-home-");
  const env = isolatedGitEnv();
  const library = join(homedir, "learn-rig", "rigs");
  const config = () => readFileSync(join(homedir, "learn-rig", "config.json"), "utf8");
  return { homedir, env, library, config };
}

const FLAGS = ["--topic", "Tying knots", "--goal", "Sail a small boat"];

/** A fake web: each URL answers from the table; anything else is a 404. No network. */
const PAGE_TEXT = `<main><p>${"Knots hold because friction grows with every turn of the rope. ".repeat(6)}</p></main>`;
function web(table: Record<string, { type?: string; body: string }>) {
  const asked: string[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const page = table[url];
    return page === undefined
      ? new Response("missing", { status: 404, headers: { "content-type": "text/plain" } })
      : new Response(page.body, {
          status: 200,
          headers: { "content-type": page.type ?? "text/html" },
        });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}
const START = "https://docs.example.org/guide/start";
const SHELL = '<html><body><div id="root"></div><script src="/app.js"></script></body></html>';

describe("rig new", { timeout: 60_000 }, () => {
  it("with every flag and --git-init: asks nothing, commits the rig and prints the outline", async () => {
    const s = setup();
    const result = await rig(["new", "knots", "--no-research", ...FLAGS, "--git-init"], {
      homedir: s.homedir,
      env: s.env,
      services: { adapter: designer() },
    });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    const dir = join(s.library, "knots");
    expect(readdirSync(dir).sort()).toEqual([
      ".git",
      ".gitignore",
      "LICENSE",
      "README.md",
      "curriculum.yaml",
      "rig.yaml",
    ]);
    expect(parse(readFileSync(join(dir, "rig.yaml"), "utf8"))).toMatchObject({
      id: "knots",
      learner: { goal: "Sail a small boat" },
    });
    expect(result.out).toContain(`Created the rig at ${dir}`);
    expect(result.out).toContain("Proposed topic list");
    expect(result.out).toContain("The overhand knot (overhand)");
    expect(result.out).toContain("Levels: L0 Overview (250 words), L1 Practice (600 words)");
    expect(result.out).toContain("Mentor: Rowan");
    expect(result.out).toContain("question for you: Reading or hands-on?");
    expect(result.out).toContain('rig revise knots "<note>"');
    expect(result.out).toContain("rig approve knots");
  });

  it("--json prints the job result with the notes", async () => {
    const s = setup();
    const result = await rig(["new", "knots", "--no-research", ...FLAGS, "--git-init", "--json"], {
      homedir: s.homedir,
      env: s.env,
      services: { adapter: designer() },
    });
    expect(result.code).toBe(0);
    const json = JSON.parse(result.out);
    expect(json.tasks[0].notes).toEqual(["question for you: Reading or hands-on?"]);
    expect(json.rig.id).toBe("knots");
  });

  it("without a topic and without a terminal: exit 2 naming the flag", async () => {
    const s = setup();
    const result = await rig(["new", "knots", "--no-research", "--git-init"], {
      homedir: s.homedir,
      env: s.env,
    });
    expect(result.code).toBe(2);
    expect(result.err).toContain("--topic");
    expect(existsSync(join(s.library, "knots"))).toBe(false);
  });

  it("an invalid rig id: exit 2", async () => {
    const s = setup();
    const result = await rig(["new", "Bad Id", ...FLAGS], { homedir: s.homedir, env: s.env });
    expect(result.code).toBe(2);
  });

  it("prompts fill the missing answers; an empty compare answer means no bridge", async () => {
    const s = setup();
    const prompter = user({
      confirm: (message) => message.includes("its own repository"),
      input: (message) =>
        message.startsWith("What do you want to learn")
          ? "Tying knots"
          : message.startsWith("How much time")
            ? "Weekends"
            : "",
    });
    const result = await rig(["new", "knots", "--no-research"], {
      homedir: s.homedir,
      env: s.env,
      prompter,
      services: { adapter: designer() },
    });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(prompter.asked[0]).toContain("is not inside a git repository");
    expect(prompter.asked.some((q) => q.startsWith("Compare it with"))).toBe(true);
    const manifest = parse(readFileSync(join(s.library, "knots", "rig.yaml"), "utf8"));
    expect(manifest.learner.time).toBe("Weekends");
    expect(manifest).not.toHaveProperty("bridges");
    expect(manifest.license).toBe("CC-BY-4.0");
  });

  it("--compare declares one bridge", async () => {
    const s = setup();
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--compare", "Azure", "--git-init"],
      {
        homedir: s.homedir,
        env: s.env,
        services: { adapter: designer() },
      },
    );
    expect(result.code).toBe(0);
    const manifest = parse(readFileSync(join(s.library, "knots", "rig.yaml"), "utf8"));
    expect(manifest.bridges).toEqual([{ id: "azure", label: "Azure", familiar: "Azure" }]);
  });

  it("a new --local source needs --yes without a terminal; with it, it is added", async () => {
    const s = setup();
    const notes = tempDir("learn-rig-notes-");
    await rig(["config", "path"], { homedir: s.homedir, env: s.env });
    const before = s.config();
    const refused = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--local", `notes=${notes}`, "--git-init"],
      {
        homedir: s.homedir,
        env: s.env,
        services: { adapter: designer() },
      },
    );
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("pass --yes");
    expect(s.config()).toBe(before);
    expect(existsSync(join(s.library, "knots"))).toBe(false);

    const added = await rig(
      [
        "new",
        "knots",
        "--no-research",
        ...FLAGS,
        "--local",
        `notes=${notes}`,
        "--yes",
        "--git-init",
      ],
      { homedir: s.homedir, env: s.env, services: { adapter: designer() } },
    );
    expect(added.err).toBe("");
    expect(added.code).toBe(0);
    expect(added.out).toContain("These sources will be added to your source registry:");
    expect(added.out).toMatch(/notes\s+local/);
    expect(JSON.parse(s.config()).sources.notes.type).toBe("local");
    const manifest = parse(readFileSync(join(s.library, "knots", "rig.yaml"), "utf8"));
    expect(manifest.sourcePolicy.local).toEqual(["notes"]);
    expect(manifest.citations).toBe("required");
  });

  it("an existing --local id with another folder: exit 2", async () => {
    const s = setup();
    const a = tempDir("learn-rig-notes-");
    const b = tempDir("learn-rig-notes-");
    await rig(["sources", "add", "notes", "--local", a], { homedir: s.homedir, env: s.env });
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--local", `notes=${b}`, "--git-init"],
      {
        homedir: s.homedir,
        env: s.env,
      },
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain("already registered");
  });

  it("an unknown --mcp id: exit 3, and the registry is unchanged", async () => {
    const s = setup();
    const notes = tempDir("learn-rig-notes-");
    await rig(["config", "path"], { homedir: s.homedir, env: s.env });
    const before = s.config();
    const result = await rig(
      [
        "new",
        "knots",
        "--no-research",
        ...FLAGS,
        "--local",
        `notes=${notes}`,
        "--mcp",
        "docs",
        "--yes",
        "--git-init",
      ],
      { homedir: s.homedir, env: s.env },
    );
    expect(result.code).toBe(3);
    expect(result.err).toContain("rig sources add docs --mcp-command");
    expect(s.config()).toBe(before);
  });

  it("a non-empty target: exit 2 before any question, and nothing is created", async () => {
    const s = setup();
    const dir = join(s.library, "knots");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "mine.txt"), "x");
    const prompter = user({});
    const result = await rig(["new", "knots", "--no-research"], {
      homedir: s.homedir,
      env: s.env,
      prompter,
    });
    expect(result.code).toBe(2);
    expect(prompter.asked).toEqual([]);
    expect(readdirSync(dir)).toEqual(["mine.txt"]);
  });

  it("no git identity: exit 3 before any question", async () => {
    const s = setup();
    const prompter = user({});
    const result = await rig(["new", "knots", "--no-research", "--git-init"], {
      homedir: s.homedir,
      env: isolatedGitEnv(false),
      prompter,
    });
    expect(result.code).toBe(3);
    expect(prompter.asked).toEqual([]);
  });

  it("outside any repository with neither flag nor terminal: exit 3 naming the flag", async () => {
    const s = setup();
    const result = await rig(["new", "knots", "--no-research", ...FLAGS], {
      homedir: s.homedir,
      env: s.env,
    });
    expect(result.code).toBe(3);
    expect(result.err).toContain("--git-init");
    expect(result.err).toContain("rig config set git-init always");
    expect(existsSync(join(s.library, "knots"))).toBe(false);
  });

  it("the git question answered No (the default): exit 3, no other question, config unchanged", async () => {
    const s = setup();
    await rig(["config", "path"], { homedir: s.homedir, env: s.env });
    const before = s.config();
    const prompter = user({});
    const result = await rig(["new", "knots", "--no-research"], {
      homedir: s.homedir,
      env: s.env,
      prompter,
    });
    expect(result.code).toBe(3);
    expect(prompter.asked).toHaveLength(1);
    expect(prompter.asked[0]).toContain("is not inside a git repository");
    expect(s.config()).toBe(before);
    expect(existsSync(join(s.library, "knots"))).toBe(false);
  });

  it("the setting `always` makes the rig its own repository without asking", async () => {
    const s = setup();
    await rig(["config", "set", "git-init", "always"], { homedir: s.homedir, env: s.env });
    const prompter = user({});
    const result = await rig(["new", "knots", "--no-research", ...FLAGS, "--license", "CC0-1.0"], {
      homedir: s.homedir,
      env: s.env,
      prompter,
      services: { adapter: designer() },
    });
    expect(result.code).toBe(0);
    expect(prompter.asked.some((q) => q.includes("git repository"))).toBe(false);
    expect(readFileSync(join(s.library, "knots", "LICENSE"), "utf8")).toContain("CC0-1.0");
  });

  it("--in inside a parent repository: no question, no new repository, no root files", async () => {
    const s = setup();
    const project = tempDir("learn-rig-project-");
    await execa("git", ["init", "-q"], { cwd: project, env: s.env });
    const prompter = user({});
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--in", "rigs", "--web", "example.org"],
      {
        homedir: s.homedir,
        env: s.env,
        cwd: project,
        prompter,
        services: { adapter: designer() },
      },
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(prompter.asked.some((q) => q.includes("git repository"))).toBe(false);
    const dir = join(project, "rigs", "knots");
    expect(readdirSync(dir).sort()).toEqual(["curriculum.yaml", "rig.yaml"]);
    expect(result.out).toContain(`rig approve ${dir}`);
  });

  it("--dry-run creates no folder, changes no registry and writes no job log", async () => {
    const s = setup();
    const notes = tempDir("learn-rig-notes-");
    await rig(["config", "path"], { homedir: s.homedir, env: s.env });
    const before = s.config();
    const result = await rig(
      [
        "new",
        "knots",
        "--no-research",
        ...FLAGS,
        "--local",
        `notes=${notes}`,
        "--git-init",
        "--dry-run",
      ],
      { homedir: s.homedir, env: s.env, services: { adapter: designer() } },
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("topic: Tying knots");
    expect(result.out).toContain("would add these sources to your source registry:");
    expect(result.out).toContain(`would run git init in ${join(s.library, "knots")}`);
    expect(s.config()).toBe(before);
    expect(existsSync(join(s.library, "knots"))).toBe(false);
    expect(readdirSync(join(s.homedir, "learn-rig", "jobs"))).toEqual([]);
  });

  it("--url: the fragment is removed, the host is added exactly, and startPages is written", async () => {
    const s = setup();
    const net = web({ [START]: { body: PAGE_TEXT } });
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--url", `${START}#intro`, "--git-init"],
      {
        homedir: s.homedir,
        env: s.env,
        services: { adapter: designer(), fetch: net.fetch },
      },
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(net.asked).toEqual([START]);
    expect(result.out).toContain("Web domains added for your starting pages: docs.example.org");
    expect(result.out).toContain(`${START}: readable`);
    const manifest = parse(readFileSync(join(s.library, "knots", "rig.yaml"), "utf8"));
    expect(manifest.startPages).toEqual([START]);
    expect(manifest.contract).toBe("^1.1.0");
    expect(manifest.sourcePolicy.web.domains).toEqual(["docs.example.org"]);
  });

  it("--url on a host a --web domain already covers adds no domain", async () => {
    const s = setup();
    const net = web({ [START]: { body: PAGE_TEXT } });
    const result = await rig(
      [
        "new",
        "knots",
        "--no-research",
        ...FLAGS,
        "--web",
        "example.org",
        "--url",
        START,
        "--git-init",
      ],
      { homedir: s.homedir, env: s.env, services: { adapter: designer(), fetch: net.fetch } },
    );
    expect(result.code).toBe(0);
    expect(result.out).not.toContain("Web domains added");
    const manifest = parse(readFileSync(join(s.library, "knots", "rig.yaml"), "utf8"));
    expect(manifest.sourcePolicy.web.domains).toEqual(["example.org"]);
  });

  it.each([
    ["http://docs.example.org/a", "not https"],
    ["docs.example.org/a", "not a URL"],
    ["https://docs.example.org:8443/a", "port"],
  ])("--url %s: exit 2 before anything is fetched or created", async (url, words) => {
    const s = setup();
    const net = web({});
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--url", url, "--git-init"],
      {
        homedir: s.homedir,
        env: s.env,
        services: { adapter: designer(), fetch: net.fetch },
      },
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain(words);
    expect(net.asked).toEqual([]);
    expect(existsSync(join(s.library, "knots"))).toBe(false);
  });

  it("an unreadable page without a terminal: exit 2 listing each problem, nothing created", async () => {
    const s = setup();
    const app = "https://docs.example.org/app";
    const pdf = "https://docs.example.org/guide.pdf";
    const net = web({
      [START]: { body: PAGE_TEXT },
      [app]: { body: SHELL },
      [pdf]: { type: "application/pdf", body: "%PDF" },
    });
    const result = await rig(
      [
        "new",
        "knots",
        "--no-research",
        ...FLAGS,
        "--url",
        START,
        "--url",
        app,
        "--url",
        pdf,
        "--git-init",
      ],
      { homedir: s.homedir, env: s.env, services: { adapter: designer(), fetch: net.fetch } },
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain("these starting pages can't be read");
    expect(result.err).toContain(`${app}: `);
    expect(result.err).toContain("JavaScript");
    expect(result.err).toContain(`${pdf}: `);
    expect(result.err).not.toContain(`${START}: `);
    expect(existsSync(join(s.library, "knots"))).toBe(false);
    expect(readdirSync(join(s.homedir, "learn-rig", "jobs"))).toEqual([]);
  });

  it("at a terminal, an unreadable page may be dropped, and its domain goes with it", async () => {
    const s = setup();
    const app = "https://app.example.net/start";
    const net = web({ [START]: { body: PAGE_TEXT }, [app]: { body: SHELL } });
    const prompter = user({ confirm: (message) => message.startsWith("Drop") });
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--url", START, "--url", app, "--git-init"],
      {
        homedir: s.homedir,
        env: s.env,
        prompter,
        services: { adapter: designer(), fetch: net.fetch },
      },
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(prompter.asked).toContain(`Drop ${app} and continue?`);
    const manifest = parse(readFileSync(join(s.library, "knots", "rig.yaml"), "utf8"));
    expect(manifest.startPages).toEqual([START]);
    expect(manifest.sourcePolicy.web.domains).toEqual(["docs.example.org"]);
  });

  it("at a terminal, keeping an unreadable page is exit 2", async () => {
    const s = setup();
    const net = web({ [START]: { body: SHELL } });
    const prompter = user({ confirm: () => false });
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--url", START, "--git-init"],
      {
        homedir: s.homedir,
        env: s.env,
        prompter,
        services: { adapter: designer(), fetch: net.fetch },
      },
    );
    expect(result.code).toBe(2);
    expect(existsSync(join(s.library, "knots"))).toBe(false);
  });

  it("the prompt asks for starting pages, one per answer, until an empty one", async () => {
    const s = setup();
    const second = "https://docs.example.org/guide/next";
    const net = web({ [START]: { body: PAGE_TEXT }, [second]: { body: PAGE_TEXT } });
    let pages = [START, second];
    const prompter = user({
      confirm: (message) => message.includes("its own repository"),
      input: (message) =>
        message.startsWith("What do you want to learn")
          ? "Tying knots"
          : message.startsWith("Specific pages") || message.startsWith("Another page")
            ? (() => {
                const [next, ...rest] = pages;
                pages = rest;
                return next ?? "";
              })()
            : "",
    });
    const result = await rig(["new", "knots", "--no-research"], {
      homedir: s.homedir,
      env: s.env,
      prompter,
      services: { adapter: designer(), fetch: net.fetch },
    });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(prompter.asked).toContain("Specific pages to start from? (one URL per line, optional)");
    const manifest = parse(readFileSync(join(s.library, "knots", "rig.yaml"), "utf8"));
    expect(manifest.startPages).toEqual([START, second]);
  });

  it("--dry-run with --url checks the pages, reports them and creates nothing", async () => {
    const s = setup();
    const net = web({ [START]: { body: PAGE_TEXT } });
    const result = await rig(
      ["new", "knots", "--no-research", ...FLAGS, "--url", START, "--git-init", "--dry-run"],
      { homedir: s.homedir, env: s.env, services: { adapter: designer(), fetch: net.fetch } },
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(net.asked).toEqual([START]);
    expect(result.out).toContain(`${START}: readable`);
    expect(result.out).toContain(`start page: ${START}`);
    expect(existsSync(join(s.library, "knots"))).toBe(false);
    expect(readdirSync(join(s.homedir, "learn-rig", "jobs"))).toEqual([]);
  });

  it("a failed run: exit 1, no folder left, and the confirmed sources stay", async () => {
    const s = setup();
    const notes = tempDir("learn-rig-notes-");
    const result = await rig(
      [
        "new",
        "knots",
        "--no-research",
        ...FLAGS,
        "--local",
        `notes=${notes}`,
        "--yes",
        "--git-init",
      ],
      { homedir: s.homedir, env: s.env, services: { adapter: designer({ bad: true }) } },
    );
    expect(result.code).toBe(1);
    expect(existsSync(join(s.library, "knots"))).toBe(false);
    expect(JSON.parse(s.config()).sources.notes.type).toBe("local");
    expect(result.err).toContain("stay in your source registry");
  });
});
