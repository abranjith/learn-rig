import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
export function writeAuthorOutput(
  workspace: string,
  options: { level?: string; cite?: string; bridge?: string; analogy?: boolean },
) {
  const out = join(workspace, "out");
  mkdirSync(out, { recursive: true });
  const { level = "L0", cite, bridge, analogy } = options;
  const question = (number: number, tests: string) => ({
    id: `q-script-${number}`,
    tests,
    payload: {
      prompt: `What does result ${number} show?`,
      options: [
        { id: "a", text: "Repeat" },
        { id: "b", text: "Wait" },
      ],
      answer: ["a"],
      explanation: "Repeating confirms the result.",
    },
  });
  if (level !== "bridge") {
    const beats = [1, 2, 3].map((i) =>
      [
        `::::beat{#b${i}${cite === undefined ? "" : ` cite="${cite}"`}}`,
        `The observation from step ${i} can be checked again.`,
        "",
        ...(analogy && i === 1
          ? [
              ':::analogy{familiar="A steady rhythm" concept="Repeated steps"}',
              "Keep the spacing even so each step has time.",
              "::breaks[A trial can stop early.]",
              ":::",
            ]
          : []),
        "::::",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(out, `${level}.md`),
      [
        "::::hunch",
        "What would happen if the first step were repeated?",
        "",
        ":::reveal",
        "The result would be easier to check.",
        ":::",
        "::::",
        "",
        ...beats,
      ].join("\n"),
    );
    writeFileSync(
      join(out, "questions.yaml"),
      stringify({ items: [1, 2, 3, 4].map((i) => question(i, "b1")) }),
    );
  }
  if (bridge !== undefined) {
    writeFileSync(
      join(out, "bridge-questions.yaml"),
      stringify({ items: [{ ...question(5, "m1"), bridge }] }),
    );
    if (level === "bridge") {
      mkdirSync(join(out, "bridges"));
      writeFileSync(
        join(out, "bridges", `${bridge}.md`),
        ':::mapping\n::map[A repeatable step.]{#m1 from="Known" to="New"}\n:::\n\n:::breaks\nThe result can differ.\n:::\n',
      );
    }
  }
  writeFileSync(join(workspace, "sources.json"), "[]");
}
