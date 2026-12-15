import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { execa } from "execa";
import { expect, it } from "vitest";
import { stringify } from "yaml";
import { hashSourceText } from "../../src/sources/normalize.js";
import { makeTempRig } from "../helpers/temp-repo.js";
import { MINIMAL_CURRICULUM, minimalManifest } from "../helpers/test-ops.js";
import { LIVE_MODEL } from "./scenarios.js";

const workspace = fileURLToPath(new URL("../../../../", import.meta.url));
const node = "compare-observations";
const sourceId = "field-notes";
const sourceFile = "signal.md";
const initial = [
  "Write down the position where the first signal appears.",
  "Repeat the observation at the same position.",
  "Mark the signal as reliable when two observations agree. Record disagreements.",
].join("\n");
const updated = initial.replace("two observations agree", "three observations agree");

function question(id: string, tests: string, prompt: string, correct: string, distractor: string) {
  return {
    id,
    kind: "choice",
    role: "follow_up",
    level: "L0",
    tests,
    payload: {
      prompt,
      options: [
        { id: "a", text: correct },
        { id: "b", text: distractor },
      ],
      answer: ["a"],
      explanation: correct,
    },
  };
}

it("generates practice and refreshes a lesson from a changed local source", {
  timeout: 360_000,
}, async () => {
  const temp = await makeTempRig("swimming-mini", { repo: false });
  try {
    const folder = join(temp.root, "signal-drills");
    const source = join(temp.root, "notes");
    const home = join(temp.root, "learn-rig-home");
    const content = join(folder, "nodes", node);
    await mkdir(content, { recursive: true });
    await mkdir(source);
    await writeFile(join(source, sourceFile), initial);
    await writeFile(
      join(folder, "rig.yaml"),
      minimalManifest("signal-drills", "1fb62155-3092-4bbf-ae90-4c5c20b111a6", [sourceId])
        .replace("title: A tiny rig", "title: Signal drills")
        .replace(
          "learner:",
          "kinds:\n  cheatsheet: ^1.0.0\n  flashcard: ^1.0.0\n  scenario: ^1.0.0\nlearner:",
        ),
    );
    await writeFile(
      join(folder, "curriculum.yaml"),
      MINIMAL_CURRICULUM.replace("status: proposed", "status: approved").replace(
        "      - id: basics-boss",
        `      - id: ${node}\n        title: Compare observations\n      - id: basics-boss`,
      ),
    );
    await writeFile(
      join(content, "L0.md"),
      [
        "---",
        "status: reviewed",
        "generated:",
        "  by: hand",
        "  at: 2026-12-14T00:00:00Z",
        "sources: [note]",
        "---",
        "",
        "::::hunch",
        "Is a signal confirmed after you see it once?",
        "",
        ":::reveal",
        "Repeat the observation before judging it.",
        ":::",
        "::::",
        "",
        '::::beat{#b1 cite="note"}',
        "Write down where the first signal appears so that you can compare later observations.",
        "::::",
        "",
        '::::beat{#b2 cite="note"}',
        "Repeat the observation at the same position.",
        "::::",
        "",
        '::::beat{#b3 cite="note"}',
        "Mark the signal as reliable when two observations agree. Record disagreements.",
        "::::",
        "",
        ":::cheatsheet",
        '::row[Repeat the observation at the same position.]{#r1 term="Repeat" cite="note"}',
        ":::",
        "",
      ].join("\n"),
    );
    await writeFile(
      join(content, "practice.yaml"),
      stringify({
        items: [
          question(
            "q-record",
            "b1",
            "What should you write down first?",
            "The position of the first signal.",
            "The name of the observer.",
          ),
          question(
            "q-repeat",
            "b2",
            "Where should you make the repeat observation?",
            "At the same position.",
            "At a new position.",
          ),
        ],
      }),
    );
    await writeFile(
      join(content, "sources.yaml"),
      stringify({
        records: [
          {
            id: "note",
            via: { type: "local", source: sourceId, path: sourceFile },
            fetchedAt: "2026-12-14T00:00:00Z",
            hash: await hashSourceText(initial),
          },
        ],
      }),
    );
    await temp.git("-C", folder, "init", "-q");
    await temp.git("-C", folder, "add", "-A");
    await temp.git("-C", folder, "commit", "-qm", "write the initial lesson");
    const cli = (...args: string[]) =>
      execa(
        process.execPath,
        [
          "--conditions=@learn-rig/source",
          "--import",
          "./scripts/test-support/register-ts.mjs",
          join(workspace, "apps/cli/src/bin.ts"),
          ...args,
        ],
        { cwd: workspace, env: { ...temp.env, LEARN_RIG_HOME: home }, reject: false },
      );
    const registered = await cli("sources", "add", sourceId, "--local", source);
    expect(registered.exitCode, registered.stderr).toBe(0);
    expect(await cli("validate", folder)).toMatchObject({ exitCode: 0 });
    const run = async (op: string, ...args: string[]) => {
      const result = await cli(op, folder, ...args, "--model", LIVE_MODEL, "--json");
      const parsed = JSON.parse(result.stdout || "{}") as { costUsd?: number; tasks?: unknown[] };
      console.log(
        `LIVE: ${[op, ...args].join(" ")} cost=$${parsed.costUsd?.toFixed(4) ?? "unavailable"}`,
      );
      expect(result.exitCode, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(parsed).toMatchObject({ commits: 1, status: "succeeded" });
    };
    const read = async () => (await loadRig(await createFsReader(folder))).rig;
    await run("quiz", "--node", node, "--level", "L0", "--count", "2");
    expect(
      (await read())?.content.get(node)?.practice.filter(({ role }) => role === "follow_up"),
    ).toHaveLength(4);
    expect(await cli("validate", folder)).toMatchObject({ exitCode: 0 });
    await run("assess", "--what", "cards", "--node", node);
    expect(
      (await read())?.content.get(node)?.practice.filter(({ role }) => role === "flashcard"),
    ).toMatchObject([{ from: "r1", level: "L0" }]);
    await run("assess", "--what", "scenarios", "--count", "1");
    expect((await read())?.content.get("basics-boss")?.practice).toMatchObject([
      { role: "scenario", payloadValid: true },
    ]);
    await writeFile(join(source, sourceFile), updated);
    const check = await cli("refresh", folder, "--check-only", "--json");
    expect(check.exitCode, check.stderr).toBe(0);
    expect(JSON.parse(check.stdout)).toMatchObject({
      changed: [{ node, recordId: "note", result: "changed" }],
    });
    await run("refresh", "--node", node);
    expect(await readFile(join(content, "L0.md"), "utf8")).toMatch(/\b(?:three|third|3)\b/iu);
    expect((await read())?.content.get(node)).toMatchObject({
      layers: [{ meta: { status: "draft" } }],
      sources: [{ id: "note", hash: await hashSourceText(updated) }],
    });
    expect(await cli("validate", folder, "--against", "HEAD~1")).toMatchObject({ exitCode: 0 });
  } finally {
    await temp.cleanup();
  }
});
