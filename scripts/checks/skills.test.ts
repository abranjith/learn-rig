import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseCatalogueNames } from "../skills/catalogue.ts";
import { hashBytes, lockSchema } from "../skills/lock.ts";
import { renderVoiceBlock, voiceOps } from "../skills/voice-block.ts";
import { main } from "./run.ts";
import { checkSkills } from "./skills.ts";
import { violationSchema } from "./types.ts";

const md = Buffer.from("---\nname: a\ndescription: test\n---\nbody");
const readme = "## Catalogue\n| [a](a/SKILL.md) |";
const empty = JSON.stringify({ lockVersion: 1, skills: {} });
function fixture() {
  const files = new Map([
    ["SKILL.md", md],
    ["x", md],
  ]);
  const entry = {
    repository: "https://github.com/a/b.git",
    path: "a",
    version: "1",
    commit: "a".repeat(40),
    files: { "SKILL.md": hashBytes(md), x: hashBytes(md) },
  };
  return {
    lock: JSON.stringify({ lockVersion: 1, skills: { a: entry } }),
    folders: new Map([["a", files]]),
    readme,
    files,
  };
}
it("checks integrity and catalogue membership", () => {
  const input = fixture();
  expect(checkSkills(input)).toEqual([]);
  expect(checkSkills({ ...input, lock: "{" })).toHaveLength(1);
  expect(checkSkills({ ...input, readme: "" })).toHaveLength(1);
  expect(checkSkills({ ...input, folders: new Map(), readme: "" })).toMatchObject([
    { file: "skills/a" },
  ]);
  input.files.set("SKILL.md", Buffer.from(md.toString().replace("name: a", "name: b")));
  expect(checkSkills({ ...input, lock: empty })).toMatchObject([{ file: "skills/a/SKILL.md" }]);
});
it.each(["missing", "extra", "changed", "invalid"])("reports %s file", (kind) => {
  const input = fixture();
  if (kind === "missing") input.files.delete("x");
  else if (kind === "extra") input.files.set("y", md);
  else if (kind === "invalid") {
    input.lock = empty;
    input.files.set("x", Buffer.from([255]));
  } else input.files.set("x", Buffer.from("z"));
  expect(checkSkills(input)).toMatchObject([{ file: `skills/a/${kind === "extra" ? "y" : "x"}` }]);
});
it("reports stale rows as JSON and accepts empty libraries", async () => {
  let output = "";
  const deps = {
    listTree: async () => [],
    listFiles: async () => [],
    readBytes: async () => md,
    loadConfig: async () => ({}),
    readText: async (path: string) => (path.endsWith("json") ? empty : ""),
    stdout: { write: (s: string) => (output += s) },
    stderr: process.stderr,
  };
  expect(await main(["skills"], deps)).toBe(0);
  output = "";
  expect(
    await main(["skills", "--json"], {
      ...deps,
      readText: async (path) =>
        path.endsWith("json") ? empty : path === "skills/README.md" ? readme : undefined,
    }),
  ).toBe(1);
  expect(violationSchema.array().parse(JSON.parse(output))).toMatchObject([{ line: 2 }]);
});

it.each(["extra", "changed", "missing"])("checks %s copies", (kind) => {
  const input = fixture();
  const files = new Map(input.files);
  files.set(kind === "extra" ? "other" : "x", Buffer.from("changed"));
  const targets = [
    {
      dir: ".agents/skills",
      managed: ["a"],
      copies: new Map([["a", files]]),
      present: new Set(kind === "missing" ? ["spec-feature"] : ["spec-feature", "a"]),
    },
  ];
  expect(checkSkills({ ...input, targets })).toMatchObject([
    { message: expect.stringContaining("pnpm skills:sync") },
  ]);
});

it("checks exact voice blocks on only the seven learner ops", () => {
  const input = fixture();
  const ops: Record<string, string> = Object.fromEntries(
    voiceOps.map((op) => [op, renderVoiceBlock("Hello")]),
  );
  ops.review = "ignored";
  const check = () =>
    checkSkills({
      ...input,
      ops,
      folders: new Map([
        [
          "learn-rig-voice",
          new Map([
            ["references/content-voice.md", Buffer.from("Hello")],
            ["SKILL.md", Buffer.from(md.toString().replace("name: a", "name: learn-rig-voice"))],
          ]),
        ],
      ]),
      readme: readme.replace("[a]", "[learn-rig-voice]"),
      lock: empty,
    });
  expect(check()).toEqual([]);
  ops.author = "";
  ops.quiz = renderVoiceBlock("Edited");
  expect(check().map((v) => v.file)).toEqual([
    "packages/runner/skills/author/SKILL.md",
    "packages/runner/skills/quiz/SKILL.md",
  ]);
});

it("lists exactly the on-disk skills and their pinned versions", () => {
  const root = new URL("../../skills/", import.meta.url);
  const read = (path: string) => readFileSync(new URL(path, root), "utf8");
  const text = read("README.md");
  const rows = parseCatalogueNames(text);
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  expect(rows.map((r) => r.name).sort()).toEqual(folders.sort());
  const lock = lockSchema.parse(JSON.parse(read("skills.lock.json")));
  for (const [name, entry] of Object.entries(lock.skills)) {
    const line = rows.find((r) => r.name === name)?.line ?? 0;
    expect(text.split("\n")[line - 1]?.split("|")[5]?.trim()).toBe(entry.version);
  }
});
