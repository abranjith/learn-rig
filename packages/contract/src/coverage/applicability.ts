import type { NodeContent } from "../model.js";
import type { CurriculumNode } from "../schemas/curriculum.js";

/** Whether an active curriculum node should have a layer at this declared level. */
export function expectedLayer(node: CurriculumNode, level: string): boolean {
  return !node.retired && (node.role === "concept" || (node.role === "overview" && level === "L0"));
}

/** A declared bridge applies to an active concept once it has a layer. */
export function expectsOverlay(node: CurriculumNode, content: NodeContent | undefined): boolean {
  return !node.retired && node.role === "concept" && (content?.layers.length ?? 0) > 0;
}
