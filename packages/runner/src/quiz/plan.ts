import { levelIndex, type QuizArgs, type Rig } from "@learn-rig/contract";
import { scopedTaskId } from "../ids/slug.js";
import type { TaskPlan } from "../ops/types.js";

export function checkQuizArgs(args: QuizArgs, rig: Rig | undefined): string[] {
  if (rig === undefined) return [];
  const depth = levelIndex(args.level);
  if (depth === undefined || rig.manifest.levels[depth] === undefined) {
    return [`level ${args.level} is not declared in rig.yaml`];
  }
  const node = rig.curriculum?.tracks
    .filter((track) => !track.retired)
    .flatMap((track) => track.nodes)
    .find((node) => !node.retired && node.id === args.node);
  if (node === undefined) return [`unknown or retired node "${args.node}"`];
  if (node.role === "boss") return ["boss nodes get scenarios from rig assess"];
  if (!rig.content.get(args.node)?.layers.some(({ level }) => level === depth)) {
    return [`write ${args.level} first with rig author`];
  }
  return [];
}

export function planQuiz(args: QuizArgs): TaskPlan {
  return {
    id: scopedTaskId("quiz", args.node, 1, `-${args.level.toLowerCase()}`),
    scope: `node:${args.node}/${args.level}/quiz`,
    nodes: [args.node],
    data: args,
  };
}
