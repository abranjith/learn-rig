import { levelId, levelIndex } from "../ids.js";
import type { NodeContent, Rig } from "../model.js";
import type { Track } from "../schemas/curriculum.js";

/** Concept layers required before generating scenarios for a track. */
export function missingScenarioLayers(rig: Rig, track: Track, level: string): string[] {
  const depth = levelIndex(level);
  return track.nodes
    .filter(
      ({ id, retired, role }) =>
        !retired &&
        role === "concept" &&
        !rig.content.get(id)?.layers.some((layer) => layer.level === depth),
    )
    .map(({ id }) => id);
}

/** Resolves flashcards to rows. Older cards may omit the row's layer level. */
export function activeCardRows(content: NodeContent | undefined): ReadonlySet<string> {
  return new Set(
    (content?.practice ?? []).flatMap(({ role, retired, from, level }) =>
      role === "flashcard" && !retired && from !== undefined ? [cardRowKey(from, level)] : [],
    ),
  );
}

export function cardRowKey(id: string, level?: string): string {
  return level === undefined ? id : `${level}/${id}`;
}

export function hasActiveCard(rows: ReadonlySet<string>, id: string, level: string): boolean {
  return rows.has(cardRowKey(id, level)) || rows.has(id);
}

export function cardCoverage(content: NodeContent | undefined, level?: string) {
  const from = activeCardRows(content);
  let rows = 0;
  let carded = 0;
  let rowsWithoutId = 0;
  for (const layer of content?.layers ?? []) {
    const layerLevel = levelId(layer.level);
    if (level !== undefined && layerLevel !== level) continue;
    for (const sheet of layer.cheatsheets) {
      for (const row of sheet.rows) {
        if (row.id === undefined) rowsWithoutId += 1;
        else {
          rows += 1;
          if (hasActiveCard(from, row.id, layerLevel)) carded += 1;
        }
      }
    }
  }
  return { rows, carded, rowsWithoutId };
}

export function activeScenarioCount(content: NodeContent | undefined): number {
  return (
    content?.practice.filter(({ retired, role }) => !retired && role === "scenario").length ?? 0
  );
}
