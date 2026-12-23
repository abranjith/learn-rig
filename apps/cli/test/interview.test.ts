import { realpathSync } from "node:fs";
import type { SourceRegistry } from "@learn-rig/contract/node";
import { describe, expect, it } from "vitest";
import {
  confirmAdditions,
  describeAdditions,
  type InterviewFlags,
  normalizeStartPage,
  runInterview,
} from "../src/interview.js";
import type { Prompter } from "../src/prompts.js";
import { tempDir } from "./helpers/io.js";

const NO_FLAGS: InterviewFlags = { web: [], local: [], mcp: [], url: [] };
const NOW = () => new Date("2026-12-13T10:00:00.000Z");

/** Answers from queues per method; records the questions. */
function queued(answers: {
  confirm?: boolean[];
  input?: string[];
  password?: string[];
  checkbox?: string[][];
}): Prompter & { readonly asked: string[] } {
  const asked: string[] = [];
  const take = <T>(queue: T[] | undefined, fallback: T): T => queue?.shift() ?? fallback;
  return {
    asked,
    confirm: async (message) => {
      asked.push(message);
      return take(answers.confirm, false);
    },
    input: async (message, options) => {
      asked.push(message);
      // As at a terminal: an empty answer is the default.
      const value = take(answers.input, "");
      return value === "" ? (options?.default ?? "") : value;
    },
    password: async (message) => {
      asked.push(message);
      return take(answers.password, "");
    },
    checkbox: async (message) => {
      asked.push(message);
      return take(answers.checkbox, []);
    },
  };
}

const registry = (dir: string): SourceRegistry => ({
  notes: { type: "local", root: dir, addedAt: "2026-12-01T00:00:00.000Z" },
  docs: {
    type: "mcp",
    server: { transport: "stdio", id: "docs", command: "docs-server", args: [], env: {} },
    readTools: [],
    addedAt: "2026-12-01T00:00:00.000Z",
  },
});

describe("runInterview from flags", () => {
  it("equals the flags, and asks nothing without a prompter", async () => {
    const dir = realpathSync(tempDir("learn-rig-notes-"));
    const result = await runInterview({
      id: "knots",
      flags: {
        ...NO_FLAGS,
        topic: " Tying knots ",
        goal: "Sail",
        prior: "",
        compare: "Laces",
        license: "CC0-1.0",
        web: ["Example.org"],
        search: true,
        local: [`notes=${dir}`],
        mcp: ["docs"],
      },
      registry: registry(dir),
      cwd: dir,
    });
    expect(result).toEqual({
      args: {
        id: "knots",
        topic: "Tying knots",
        goal: "Sail",
        compare: { familiar: "Laces" },
        license: "CC0-1.0",
        sources: {
          local: ["notes"],
          mcp: ["docs"],
          web: { domains: ["example.org"], search: true },
        },
      },
      additions: [],
      pageDomains: [],
    });
  });

  it("a new local folder becomes an addition, resolved against the current folder", async () => {
    const cwd = tempDir("learn-rig-cwd-");
    const sub = tempDir("learn-rig-notes-");
    const result = await runInterview({
      id: "knots",
      flags: { ...NO_FLAGS, topic: "t", local: [`mine=${sub}`] },
      registry: {},
      cwd,
      now: NOW,
    });
    expect(result.additions).toEqual([
      {
        id: "mine",
        entry: { type: "local", root: realpathSync(sub), addedAt: "2026-12-13T10:00:00.000Z" },
      },
    ]);
  });

  it.each([
    [{ local: ["no-equals"] }, "--local expects <id>=<folder>"],
    [{ local: ["Bad=/x"] }, "not a valid source id"],
    [{ local: ["x=/definitely/not/here"] }, "no such folder"],
    [{ web: ["not a domain"] }, "is not a domain"],
    [{ mcp: ["notes"] }, "not an MCP server"],
  ])("refuses %j with exit 2", async (flags, message) => {
    const dir = realpathSync(tempDir("learn-rig-notes-"));
    await expect(
      runInterview({
        id: "k",
        flags: { ...NO_FLAGS, topic: "t", ...flags },
        registry: registry(dir),
        cwd: dir,
      }),
    ).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining(message) });
  });

  it("an unregistered --mcp id is exit 3", async () => {
    await expect(
      runInterview({
        id: "k",
        flags: { ...NO_FLAGS, topic: "t", mcp: ["nope"] },
        registry: {},
        cwd: "/",
      }),
    ).rejects.toMatchObject({ exitCode: 3 });
  });

  it("a local id registered as an MCP server is refused", async () => {
    const dir = realpathSync(tempDir("learn-rig-notes-"));
    await expect(
      runInterview({
        id: "k",
        flags: { ...NO_FLAGS, topic: "t", local: [`docs=${dir}`] },
        registry: registry(dir),
        cwd: dir,
      }),
    ).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining("mcp source") });
  });
});

describe("runInterview with prompts", () => {
  it("asks every missing answer, then the sources; empty answers are left out", async () => {
    const dir = realpathSync(tempDir("learn-rig-notes-"));
    const prompter = queued({
      input: [
        "Tying knots", // topic
        "", // goal
        "Nothing yet", // prior
        "", // time
        "", // compare
        "", // license → default
        "mine", // local id
        dir, // local folder
        "helper", // mcp id
        "helper-server", // mcp program
        "--stdio --quiet", // its arguments
        "API_KEY", // env names
        "docs.example.org, Example.com", // domains
      ],
      confirm: [true, false, true, false, true],
      password: ["s3cret"],
      checkbox: [["docs"]],
    });
    const result = await runInterview({
      id: "knots",
      flags: NO_FLAGS,
      prompter,
      registry: registry(dir),
      cwd: dir,
      now: NOW,
    });
    expect(result.args).toEqual({
      id: "knots",
      topic: "Tying knots",
      prior: "Nothing yet",
      license: "CC-BY-4.0",
      sources: {
        local: ["mine"],
        mcp: ["docs", "helper"],
        web: { domains: ["docs.example.org", "example.com"], search: true },
      },
    });
    expect(result.additions.map((a) => a.id)).toEqual(["mine", "helper"]);
    const helper = result.additions[1]?.entry;
    expect(helper).toMatchObject({
      type: "mcp",
      server: {
        command: "helper-server",
        args: ["--stdio", "--quiet"],
        env: { API_KEY: "s3cret" },
      },
    });
    expect(prompter.asked).toContain("Value of API_KEY:");
    // The secret never shows up in the description of the additions.
    expect(describeAdditions(result.additions).join("\n")).not.toContain("s3cret");
  });

  it("source flags skip the source questions", async () => {
    const prompter = queued({ input: ["", "", "", "", ""] });
    await runInterview({
      id: "knots",
      flags: { ...NO_FLAGS, topic: "t", web: ["example.org"] },
      prompter,
      registry: {},
      cwd: "/",
    });
    expect(prompter.asked.some((q) => q.includes("source"))).toBe(false);
  });

  it("a blank topic at the prompt is still required", async () => {
    await expect(
      runInterview({
        id: "k",
        flags: NO_FLAGS,
        prompter: queued({ input: ["   "] }),
        registry: {},
        cwd: "/",
      }),
    ).rejects.toMatchObject({ exitCode: 2 });
  });
});

describe("confirmAdditions", () => {
  const additions = [
    {
      id: "mine",
      entry: { type: "local" as const, root: "/notes", addedAt: "2026-12-13T10:00:00.000Z" },
    },
  ];

  it("nothing to add asks nothing", async () => {
    const lines: string[] = [];
    await confirmAdditions([], {}, (line) => lines.push(line));
    expect(lines).toEqual([]);
  });

  it("--yes adds without asking; no terminal without --yes is exit 2", async () => {
    const lines: string[] = [];
    await confirmAdditions(additions, { yes: true }, (line) => lines.push(line));
    expect(lines[1]).toMatch(/mine\s+local\s+\/notes/);
    await expect(confirmAdditions(additions, {}, () => {})).rejects.toMatchObject({
      exitCode: 2,
      message: expect.stringContaining("pass --yes"),
    });
  });

  it("at a terminal asks; No is exit 2", async () => {
    await confirmAdditions(additions, { prompter: queued({ confirm: [true] }) }, () => {});
    await expect(
      confirmAdditions(additions, { prompter: queued({ confirm: [false] }) }, () => {}),
    ).rejects.toMatchObject({ exitCode: 2 });
  });
});

describe("starting pages", () => {
  const run = (flags: Partial<InterviewFlags>) =>
    runInterview({
      id: "knots",
      flags: { ...NO_FLAGS, topic: "Tying knots", ...flags },
      registry: {},
      cwd: process.cwd(),
    });

  it("normalizeStartPage removes the fragment and refuses what can't be read", () => {
    expect(normalizeStartPage(" https://docs.example.org/a#b ")).toBe("https://docs.example.org/a");
    expect(normalizeStartPage("https://docs.example.org:443/a")).toBe("https://docs.example.org/a");
    expect(() => normalizeStartPage("http://docs.example.org/a")).toThrow(/not https/);
    expect(() => normalizeStartPage("ftp://docs.example.org/a")).toThrow(/not https/);
    expect(() => normalizeStartPage("nonsense")).toThrow(/not a URL/);
    expect(() => normalizeStartPage("https://u:p@docs.example.org/a")).toThrow(/credentials/);
  });

  it("adds each new host exactly, once, and keeps the pages in order without duplicates", async () => {
    const result = await run({
      url: [
        "https://docs.example.org/a",
        "https://docs.example.org/b#x",
        "https://docs.example.org/a#again",
        "https://help.example.net/c",
      ],
    });
    expect(result.args.startPages).toEqual([
      "https://docs.example.org/a",
      "https://docs.example.org/b",
      "https://help.example.net/c",
    ]);
    expect(result.args.sources?.web?.domains).toEqual(["docs.example.org", "help.example.net"]);
    expect(result.pageDomains).toEqual(["docs.example.org", "help.example.net"]);
  });

  it("a host covered by a --web domain is not added again", async () => {
    const result = await run({ web: ["example.org"], url: ["https://docs.example.org/a"] });
    expect(result.args.sources?.web?.domains).toEqual(["example.org"]);
    expect(result.pageDomains).toEqual([]);
  });

  it("no --url: no startPages", async () => {
    const result = await run({});
    expect(result.args).not.toHaveProperty("startPages");
    expect(result.pageDomains).toEqual([]);
  });
});

describe("the interview with research", () => {
  const ask = async (
    answers: Parameters<typeof queued>[0],
    flags: Partial<InterviewFlags> = {},
  ) => {
    const prompter = queued(answers);
    const order: string[] = [];
    const recorded: Prompter = {
      ...prompter,
      input: (message, options) => {
        order.push(message);
        return prompter.input(message, options);
      },
    };
    const result = await runInterview({
      id: "knots",
      flags: { ...NO_FLAGS, research: true, ...flags },
      prompter: recorded,
      registry: {},
      cwd: "/",
      say: (line) => order.push(line),
    });
    return { result, order };
  };

  it("says that answers may be searched before it asks for the goal, then asks for sites", async () => {
    const { result, order } = await ask({
      input: [
        "Tying knots",
        "",
        "",
        "",
        "",
        "",
        "good.example.org",
        "Bad.example.net, ads.example.com",
        "https://start.example.com/a",
      ],
    });
    expect(order).toEqual([
      "What do you want to learn?",
      "Your answers may appear in web searches.",
      "What is your goal? (optional)",
      "What do you already know about it? (optional)",
      "How much time do you have? (optional)",
      "Compare it with something you already know? (optional, for example a related subject)",
      "Content license:",
      "Sites you already trust? (comma-separated, optional)",
      "Sites to avoid? (comma-separated, optional)",
      "Specific pages to start from? (one URL per line, optional)",
      "Another page? (empty to finish)",
    ]);
    expect(result.args).toMatchObject({
      research: true,
      avoid: ["bad.example.net", "ads.example.com"],
      startPages: ["https://start.example.com/a"],
      sources: { web: { domains: ["good.example.org", "start.example.com"], search: false } },
    });
  });

  it("says it once when every answer is a flag", async () => {
    const lines: string[] = [];
    const flags = { ...NO_FLAGS, topic: "Knots", goal: "Sail", research: true };
    const input = { id: "knots", registry: {}, cwd: "/", say: (line: string) => lines.push(line) };
    await runInterview({ ...input, flags });
    expect(lines).toEqual(["Your answers may appear in web searches."]);
    const without = await runInterview({ ...input, flags: { ...flags, research: false } });
    expect(lines).toHaveLength(1);
    expect(without.args).not.toHaveProperty("research");
  });

  it("refuses contradictions with exit 2", async () => {
    const topic = { topic: "Knots" };
    await expect(
      ask({}, { ...topic, research: false, avoid: ["a.example"] }),
    ).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining("--no-research") });
    for (const more of [
      { web: ["docs.example.org"] },
      { url: ["https://docs.example.org/page"] },
    ]) {
      await expect(ask({}, { ...topic, ...more, avoid: ["example.org"] })).rejects.toMatchObject({
        exitCode: 2,
        message: expect.stringContaining("both a site to use and a site to avoid"),
      });
    }
    await expect(ask({}, { ...topic, avoid: ["https://x.example"] })).rejects.toThrow(/--avoid:/);
  });
});
