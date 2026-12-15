import {
  type AuthorArgs,
  type CurriculumNode,
  levelId,
  levelIndex,
  type Rig,
} from "@learn-rig/contract";
import { stringify } from "yaml";
import type { OpContext, StagedTask, TaskPlan } from "../ops/types.js";
import type { AuthorTaskData } from "./plan.js";
import { authorReference } from "./reference.js";

function rigContext({ manifest }: Rig): string {
  return [
    `# ${manifest.title}`,
    manifest.description ?? "",
    "Learner:",
    stringify(manifest.learner).trimEnd(),
    "Levels:",
    ...manifest.levels.map(
      ({ label, guidance }, index) => `- ${levelId(index)} ${label}: ${guidance}`,
    ),
    "Bridges:",
    ...manifest.bridges.map(({ id, label, familiar }) => `- ${id} (${label}): ${familiar}`),
    `Citations: ${manifest.citations}`,
    "Allowed source ids and domains:",
    stringify(manifest.sourcePolicy).trimEnd(),
    "",
  ].join("\n");
}

function describeNode(node: CurriculumNode): string {
  return `- ${node.id} (${node.role}): ${node.title}${node.summary === undefined ? "" : ` — ${node.summary}`}`;
}

function nodeContext(rig: Rig, id: string): string {
  const tracks = (rig.curriculum?.tracks ?? []).filter((track) => !track.retired);
  const track = tracks.find((entry) => entry.nodes.some((node) => node.id === id && !node.retired));
  const nodes = track?.nodes.filter((node) => !node.retired) ?? [];
  const index = nodes.findIndex((node) => node.id === id);
  const node = nodes[index];
  if (node === undefined || track === undefined)
    throw new Error(`author node ${id} is absent at HEAD`);
  const prerequisites = tracks
    .flatMap((entry) => entry.nodes)
    .filter(
      ({ id, retired, formerly }) =>
        !retired &&
        node.requires.some((required) => required === id || formerly.includes(required)),
    );
  const neighbors =
    node.role === "overview" ? nodes : nodes.slice(Math.max(0, index - 1), index + 2);
  return [
    `# ${node.title}`,
    stringify(node).trimEnd(),
    `Track: ${track.title} (${track.id})`,
    track.summary ?? "",
    "Prerequisites:",
    ...prerequisites.map(describeNode),
    node.role === "overview" ? "Track outline:" : "Neighbors:",
    ...neighbors.filter((entry) => entry.id !== id).map(describeNode),
    "",
  ].join("\n");
}

export async function stageAuthor(ctx: OpContext<AuthorArgs>, task: TaskPlan): Promise<StagedTask> {
  const data = task.data as AuthorTaskData;
  const rig = ctx.head;
  const depth = levelIndex(data.level);
  const level = depth === undefined ? undefined : rig?.manifest.levels[depth];
  if (rig === undefined || level === undefined || depth === undefined)
    throw new Error("author needs a committed rig and declared level");
  const folder = `nodes/${data.node}`;
  const content = rig.content.get(data.node);
  const current = ctx.args.regenerate
    ? content?.layers.find((layer) => layer.level === depth)
    : undefined;
  const flashcardRows =
    data.writeLayer && current !== undefined
      ? current.cheatsheets
          .flatMap(({ rows }) => rows)
          .filter(
            ({ id }) =>
              id !== undefined &&
              content?.practice.some(
                (item) => !item.retired && item.role === "flashcard" && item.from === id,
              ),
          )
          .map(({ id }) => id)
      : [];
  const bridgeLines = data.bridges.flatMap(({ id, writeOverlay }) => {
    const bridge = rig.manifest.bridges.find((entry) => entry.id === id);
    return [
      `- ${id} (${bridge?.label}, familiar: ${bridge?.familiar}): ${writeOverlay ? `write out/bridges/${id}.md` : `use context/overlays/${id}.md`}, and write 1–2 questions for ${data.level}`,
    ];
  });
  const files: Record<string, string> = {
    "task.md": [
      `# Author ${data.node} at ${data.level} (${level.label})`,
      level.guidance,
      `Word budget: ${level.wordBudget}`,
      `Analogies: ${level.analogies}`,
      `Citations: ${rig.manifest.citations}`,
      "",
      "Write these files:",
      ...(data.writeLayer
        ? [`- out/${data.level}.md: layer body`, "- out/questions.yaml: 4–6 follow-up questions"]
        : ["- Use context/layer.md as the existing lesson for this bridge-only task."]),
      ...(data.bridges.length > 0
        ? ["- out/bridge-questions.yaml: bridge questions as specified below"]
        : []),
      "- sources.json: records for newly read sources (an empty array is fine)",
      ...(bridgeLines.length > 0 ? ["", "Bridges:", ...bridgeLines] : []),
      ...(current === undefined
        ? []
        : [
            "",
            "Read the previous material in current/. Keep questions that still work with the same text, options, answer and explanation. Update the reference if its beat or mapping row moved.",
            "If an overlay is being rewritten, keep mapping row ids used by questions at other levels.",
          ]),
      ...(flashcardRows.length === 0
        ? []
        : [
            `Keep these cheat-sheet row ids because active flashcards refer to them: ${flashcardRows.join(", ")}.`,
          ]),
      "",
    ].join("\n"),
    "context/rig.md": rigContext(rig),
    "context/node.md": nodeContext(rig, data.node),
    ...authorReference(rig.manifest),
  };
  const sources = await ctx.readHead(`${folder}/sources.yaml`);
  files["context/sources.yaml"] = sources ?? "records: []\n";
  if (current !== undefined) {
    const questions =
      content?.practice.filter(
        (item) => !item.retired && item.role === "follow_up" && item.level === data.level,
      ) ?? [];
    if (data.writeLayer) {
      const text = await ctx.readHead(current.file);
      if (text !== undefined) files[`current/${data.level}.md`] = text;
      files["current/questions.yaml"] = stringify({
        items: questions
          .filter((item) => item.bridge === undefined)
          .map(({ id, kind, tests, payload }) => ({ id, kind, tests, payload })),
      });
    }
    if (data.bridges.length > 0) {
      files["current/bridge-questions.yaml"] = stringify({
        items: questions
          .filter((item) => data.bridges.some(({ id }) => id === item.bridge))
          .map(({ id, bridge, kind, tests, payload }) => ({ id, bridge, kind, tests, payload })),
      });
    }
  }
  for (const layer of content?.layers ?? []) {
    if (layer.level > depth || (layer.level === depth && data.writeLayer)) continue;
    const text = await ctx.readHead(layer.file);
    if (text !== undefined) {
      const path =
        layer.level === depth ? "context/layer.md" : `context/layers/${levelId(layer.level)}.md`;
      files[path] = text;
    }
  }
  for (const overlay of content?.overlays ?? []) {
    const text = await ctx.readHead(overlay.file);
    if (text !== undefined) {
      files[`context/overlays/${overlay.bridge}.md`] = text;
      if (data.bridges.some(({ id, writeOverlay }) => id === overlay.bridge && writeOverlay)) {
        files[`current/bridges/${overlay.bridge}.md`] = text;
      }
    }
  }
  return {
    files,
    prompt:
      "Read task.md, the context, the format references, and start-pages.md if present. Complete the authoring task described in task.md.",
    proposedSourcesFile: "sources.json",
  };
}
