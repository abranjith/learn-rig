import {
  analogyKind,
  beatKind,
  calloutKind,
  cheatsheetKind,
  compareKind,
  diagramKind,
  hunchKind,
  proseKind,
} from "./block-kinds.js";
import { choiceKind, flashcardKind, scenarioKind } from "./practice-kinds.js";
import type { BlockKind, Kind, PracticeKind } from "./types.js";

/**
 * Every kind learn-rig knows. The registry grows only through reviewed code changes
 * (kind proposal → approved feature); nothing adds a kind at runtime.
 */
export const KIND_REGISTRY: ReadonlyMap<string, Kind> = Object.freeze(
  new Map<string, Kind>(
    [
      proseKind,
      hunchKind,
      beatKind,
      calloutKind,
      compareKind,
      diagramKind,
      analogyKind,
      cheatsheetKind,
      choiceKind,
      flashcardKind,
      scenarioKind,
    ].map((kind) => [kind.id, Object.freeze(kind)]),
  ),
);

export function getKind(id: string): Kind | undefined {
  return KIND_REGISTRY.get(id);
}

export function getBlockKind(id: string): BlockKind | undefined {
  const kind = KIND_REGISTRY.get(id);
  return kind?.category === "block" ? kind : undefined;
}

export function getPracticeKind(id: string): PracticeKind | undefined {
  const kind = KIND_REGISTRY.get(id);
  return kind?.category === "practice" ? kind : undefined;
}
