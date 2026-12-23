import { expect, it, vi } from "vitest";
import {
  cardsPrompt,
  MAX_SCENARIO_PROMPT_BYTES,
  scenariosPrompt,
} from "../../src/assess/prompt.js";
import { fixtureFiles, rigFrom } from "../helpers/rigs.js";

const task = { what: "scenarios", track: "networking", node: "networking-boss", add: 1 } as const;
const files = fixtureFiles("aws-mini");
const read = async (path: string) => files[path];

it("uses only this challenge's first four sources, with bounded reference text", async () => {
  const rig = await rigFrom(files);
  const content = new Map(rig.content);
  const boss = content.get(task.node);
  const source = content.get("vpc-basics")?.planned[0];
  if (!boss || !source) throw new Error("missing fixture");
  const web = vi.fn(async () => ({ text: `</reference>${"a".repeat(20000)}cut` }));
  const close = vi.fn(async () => {});
  const readers = () => ({
    web,
    close,
    local: async () => ({ text: "local text" }),
    mcp: async () => ({ problem: { code: "failed" as const, message: "offline" } }),
  });
  expect(await scenariosPrompt(rig, task, read, readers)).not.toContain("Planned sources");
  expect(web).not.toHaveBeenCalled();
  content.set(task.node, {
    ...boss,
    planned: [
      source,
      { ...source, via: { type: "local", source: "notes", path: "file" } },
      {
        ...source,
        title: "unreadable",
        via: { type: "mcp", source: "docs", tool: "read", args: {} },
      },
      source,
      { ...source, title: "fifth" },
    ],
  });
  const course = { ...rig, content };
  const prompt = await scenariosPrompt(course, task, read, readers);
  expect(prompt).toContain("Planned sources for this challenge");
  expect(prompt).toContain(source.why);
  expect(prompt).toContain("local text");
  expect(prompt).not.toMatch(/aaaaacut|unreadable|fifth/);
  expect(prompt?.match(/<\/reference>/g)).toHaveLength(3);
  expect(close).toHaveBeenCalledOnce();
  const cards = { what: "cards", node: task.node, rows: [] } as const;
  expect(cardsPrompt(course, cards)).toBe(cardsPrompt(rig, cards));
  const large = async (path: string) =>
    path.endsWith("vpc-basics/L0.md") ? "a".repeat(MAX_SCENARIO_PROMPT_BYTES - 10000) : "";
  const plain = await scenariosPrompt(rig, task, large);
  expect(plain).toBeDefined();
  expect(await scenariosPrompt(course, task, large, readers)).toBe(plain);
});
