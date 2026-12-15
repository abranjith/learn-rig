import {
  analogiesOf,
  type Diagnostic,
  error,
  indexNodes,
  levelIndex,
  type Rig,
  ROOT_FIELD,
} from "@learn-rig/contract";
import type { AuthorTaskData } from "./plan.js";

function layerGates(rig: Rig, node: string, level: string, maxQuestions: number): Diagnostic[] {
  const depth = levelIndex(level);
  const layer = rig.content.get(node)?.layers.find((entry) => entry.level === depth);
  if (layer === undefined || depth === undefined) return [];
  const questions =
    rig.content
      .get(node)
      ?.practice.filter(
        (item) =>
          item.role === "follow_up" &&
          item.level === level &&
          item.bridge === undefined &&
          !item.retired,
      ) ?? [];
  const diagnostics: Diagnostic[] = [];
  if (questions.length < 4 || questions.length > maxQuestions) {
    diagnostics.push(
      error(
        "author.followups.pool",
        `nodes/${node}/practice.yaml`,
        "items",
        `write 4–${maxQuestions} follow-up questions for ${level}; found ${questions.length}`,
      ),
    );
  }
  const analogies = analogiesOf(layer).length;
  const guidance = rig.manifest.levels[depth]?.analogies;
  if (guidance === "none" && analogies > 0) {
    diagnostics.push(
      error("author.analogy.none", layer.file, ROOT_FIELD, `${level} forbids analogy blocks`),
    );
  }
  if (guidance === "encouraged" && analogies === 0) {
    diagnostics.push(
      error(
        "author.analogy.missing",
        layer.file,
        ROOT_FIELD,
        `${level} needs an analogy that explains where it breaks`,
      ),
    );
  }
  return diagnostics;
}

export function authorGates(
  rig: Rig,
  { node, level, writeLayer, bridges }: AuthorTaskData,
  declaredBridges: readonly string[],
  maxQuestions = 6,
): Diagnostic[] {
  const diagnostics = writeLayer ? layerGates(rig, node, level, maxQuestions) : [];
  if (indexNodes(rig.curriculum).get(node)?.node.role !== "concept") return diagnostics;
  const content = rig.content.get(node);
  const folder = `nodes/${node}`;
  for (const id of declaredBridges) {
    if (!content?.overlays.some((overlay) => overlay.bridge === id)) {
      diagnostics.push(
        error(
          "author.bridge.overlay.missing",
          `${folder}/bridges/${id}.md`,
          ROOT_FIELD,
          `write an overlay for bridge "${id}"`,
        ),
      );
    }
  }
  for (const { id } of bridges) {
    const count =
      content?.practice.filter(
        (item) =>
          !item.retired && item.role === "follow_up" && item.level === level && item.bridge === id,
      ).length ?? 0;
    if (count < 1 || count > 2) {
      diagnostics.push(
        error(
          "author.bridge.questions",
          `${folder}/practice.yaml`,
          "items",
          `write 1–2 questions for bridge "${id}" at ${level}; found ${count}`,
        ),
      );
    }
  }
  return diagnostics;
}
