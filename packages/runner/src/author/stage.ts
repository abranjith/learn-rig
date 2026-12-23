import {
  type AuthorArgs,
  type CurriculumNode,
  courseWebAccess,
  error,
  levelId,
  levelIndex,
  type Rig,
  ROOT_FIELD,
} from "@learn-rig/contract";
import { stringify } from "yaml";
import type { OpContext, StagedTask, TaskPlan } from "../ops/types.js";
import { plannedSourcesFile } from "../sources/planned.js";
import { type AuthorPaths, authorPaths } from "./paths.js";
import { type AuthorTaskData, type AuthorUnit, authorQuestionLimit } from "./plan.js";
import { authorReference } from "./reference.js";

function rigContext(rig: Rig): string {
  const { manifest } = rig;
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
    ...(courseWebAccess(rig) === "provided"
      ? [
          "Read pages in context/pages/. No other web pages can be opened.",
          stringify({
            local: manifest.sourcePolicy.local,
            mcp: manifest.sourcePolicy.mcp,
          }).trimEnd(),
        ]
      : ["Allowed source ids and domains:", stringify(manifest.sourcePolicy).trimEnd()]),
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

export function stageAuthor(ctx: OpContext<AuthorArgs>, task: TaskPlan): Promise<StagedTask> {
  const data = task.data as AuthorTaskData;
  return stageAuthorUnits(ctx, data.node, [data], {
    regenerate: ctx.args.regenerate,
    grouped: false,
    pages: task.providedPages,
  });
}

export async function stageAuthorUnits(
  ctx: OpContext,
  node: string,
  units: readonly AuthorUnit[],
  options: { regenerate: boolean; grouped: boolean; pages?: TaskPlan["providedPages"] },
): Promise<StagedTask> {
  const files: Record<string, string> = {};
  const content = ctx.head?.content.get(node);
  const { pages } = options;
  if (
    pages &&
    !pages.urls.size &&
    content?.planned.length &&
    content.planned.every(({ via }) => via.type === "web") &&
    !content.sources.length
  )
    return {
      files: {},
      prompt: "",
      problem: error(
        "source.none_readable",
        `nodes/${node}/sources.yaml`,
        ROOT_FIELD,
        "None of the planned pages opened. Check the pages or add another source.",
      ),
    };
  Object.assign(files, pages?.files);
  const records =
    content?.sources.map(({ id, via, section, fetchedAt, hash }) => ({
      id,
      via,
      section,
      fetchedAt,
      hash,
    })) ?? [];
  files["context/sources.yaml"] = stringify({ records });
  if (content?.planned.length)
    files["context/planned-sources.md"] = plannedSourcesFile(content.planned, pages);
  const taskDescriptions: string[] = [];
  const rewritten = new Set(
    units.flatMap(({ bridges }) =>
      bridges.filter(({ writeOverlay }) => writeOverlay).map(({ id }) => id),
    ),
  );
  for (const unit of units) {
    const staged = await stageAuthorUnit(
      ctx,
      { ...unit, node },
      authorPaths(unit.level, options.grouped),
      options.regenerate,
      rewritten,
      options.grouped,
    );
    const { "task.md": description, ...context } = staged;
    taskDescriptions.push(description ?? "");
    Object.assign(files, context);
  }
  return {
    requestDepths: units.map((u) => u.level),
    files: { "task.md": taskDescriptions.join("\n"), ...files },
    prompt:
      "Read task.md, the context, the format references, and start-pages.md if present. Complete the authoring task described in task.md.",
    proposedSourcesFile: "sources.json",
  };
}

async function stageAuthorUnit(
  ctx: OpContext,
  data: AuthorTaskData,
  paths: AuthorPaths,
  regenerate: boolean,
  rewritten: ReadonlySet<string>,
  grouped: boolean,
): Promise<Record<string, string>> {
  const rig = ctx.head;
  const depth = levelIndex(data.level);
  const level = depth === undefined ? undefined : rig?.manifest.levels[depth];
  if (rig === undefined || level === undefined || depth === undefined)
    throw new Error("author needs a committed rig and declared level");

  const content = rig.content.get(data.node);
  const current = regenerate ? content?.layers.find((layer) => layer.level === depth) : undefined;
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
  const maxQuestions = grouped ? authorQuestionLimit(content, data.level) : 6;
  const bridgeLines = data.bridges.flatMap(({ id, writeOverlay }) => {
    const bridge = rig.manifest.bridges.find((entry) => entry.id === id);
    return [
      `- ${id} (${bridge?.label}, familiar: ${bridge?.familiar}): ${writeOverlay ? `write out/bridges/${id}.md` : rewritten.has(id) ? `use the rewritten out/bridges/${id}.md` : `use context/overlays/${id}.md`}, and write 1–2 questions for ${data.level}`,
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
      `Finish with what you have. Then, if needed, write site-requests.json with up to five requests for the first depth in this task. Use a JSON array of ${courseWebAccess(rig) === "provided" ? '{"page":"https://docs.example.org/guide","reason":"..."}' : '{"site":"docs.example.org","reason":"..."}'}. Give one line per reason, at most 300 characters.`,
      "Write these files:",
      ...(data.writeLayer
        ? [
            `- ${paths.layer}: layer body`,
            `- ${paths.questions}: 4–${maxQuestions} follow-up questions`,
          ]
        : [`- Use ${paths.existingLayer} as the existing lesson for this bridge-only task.`]),
      ...(data.bridges.length > 0
        ? [`- ${paths.bridgeQuestions}: bridge questions as specified below`]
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

  if (current !== undefined) {
    const questions =
      content?.practice.filter(
        (item) => !item.retired && item.role === "follow_up" && item.level === data.level,
      ) ?? [];
    if (data.writeLayer) {
      const text = await ctx.readHead(current.file);
      if (text !== undefined) files[`current/${data.level}.md`] = text;
      files[paths.currentQuestions] = stringify({
        items: questions
          .filter((item) => item.bridge === undefined)
          .map(({ id, kind, tests, payload }) => ({ id, kind, tests, payload })),
      });
    }
    if (data.bridges.length > 0) {
      files[paths.currentBridgeQuestions] = stringify({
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
        layer.level === depth ? paths.existingLayer : `context/layers/${levelId(layer.level)}.md`;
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
  return files;
}
