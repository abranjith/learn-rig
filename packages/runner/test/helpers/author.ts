import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import type { Workspace } from "./test-ops.js";

export const AUTHOR_SKILLS = fileURLToPath(new URL("../../skills/", import.meta.url));

export function authoredBody(cite = "", options: { extra?: string; prefix?: string } = {}): string {
  const attr = cite === "" ? "" : ` cite="${cite}"`;
  const beats = [1, 2, 3].map(
    (number) =>
      `::::beat{#${options.prefix ?? "b"}${number}${attr}}\nExplanation ${number} connects the prediction to a concrete observation.\n${number === 1 ? (options.extra ?? "") : ""}\n::::`,
  );
  return [
    "::::hunch",
    "What changes when you repeat the first step?",
    "",
    ":::reveal",
    "Look for a consistent signal.",
    ":::",
    "::::",
    "",
    ...beats,
  ].join("\n");
}

export function authorQuestion(index: number, id = `q-author-${index}`, tests = "b1") {
  return {
    id,
    tests,
    payload: {
      prompt: `What does observation ${index} suggest?`,
      options: [
        { id: "a", text: "Repeat the step" },
        { id: "b", text: "Stop immediately" },
      ],
      answer: ["a"],
      explanation: "A second observation helps confirm the result.",
    },
  };
}

export function writeLesson(
  ws: Workspace,
  options: {
    level?: string;
    cite?: string;
    body?: string;
    questions?: ReturnType<typeof authorQuestion>[];
  } = {},
): void {
  mkdirSync(join(ws.dir, "out"), { recursive: true });
  ws.write(`out/${options.level ?? "L1"}.md`, options.body ?? authoredBody(options.cite ?? "s1"));
  ws.write(
    "out/questions.yaml",
    stringify({ items: options.questions ?? [1, 2, 3, 4].map((index) => authorQuestion(index)) }),
  );
  ws.write("sources.json", "[]");
}

export function writeBridgeQuestions(ws: Workspace, bridges: readonly string[]): void {
  mkdirSync(join(ws.dir, "out"), { recursive: true });
  const items = bridges.map((bridge, index) => ({
    ...authorQuestion(index + 1, `q-${bridge}-map`, "m1"),
    bridge,
  }));
  ws.write("out/bridge-questions.yaml", stringify({ items }));
}

export function writeOverlay(ws: Workspace, bridge: string, cite = "s1"): void {
  mkdirSync(join(ws.dir, "out", "bridges"), { recursive: true });
  ws.write(
    `out/bridges/${bridge}.md`,
    [
      "---",
      "aliases: [Familiar term]",
      "---",
      "",
      ":::mapping",
      `::map[Both make results repeatable.]{#m1 from="Known step" to="New step"${cite === "" ? "" : ` cite="${cite}"`}}`,
      ":::",
      "",
      ":::breaks",
      "The timing differs.",
      ":::",
      "",
    ].join("\n"),
  );
}
