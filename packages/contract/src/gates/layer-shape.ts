import { type Diagnostic, error } from "../diagnostics.js";
import { analogiesOf, beatField } from "../markdown/layer.js";
import { type Gate, indexNodes } from "./context.js";

/** Fewest and most beats per layer (plan §7 content rhythm). */
export const MIN_BEATS = 3;
export const MAX_BEATS = 6;

/** Every layer: hunch → 3–6 beats → optional cheat sheet; analogies say where they break. */
export const layerShapeGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const nodes = indexNodes(rig.curriculum);
  const levels = rig.manifest.levels.length;
  for (const content of rig.content.values()) {
    const info = nodes.get(content.folder);
    for (const layer of content.layers) {
      const file = layer.file;
      if (layer.level >= levels) {
        out.push(
          error(
            "layer.level.undeclared",
            file,
            "(file)",
            `L${layer.level} is not declared: the rig has ${levels} level(s), L0 to L${levels - 1}`,
          ),
        );
      }
      if (info?.node.role === "boss") {
        out.push(
          error(
            "layer.boss",
            file,
            "(file)",
            "boss nodes have no layers; they hold scenarios in practice.yaml",
          ),
        );
      }

      // Hunch.
      const first = layer.outline[0];
      if (layer.hunches.length === 0) {
        out.push(
          error(
            "layer.hunch.missing",
            file,
            "hunch",
            "every layer opens with a `hunch`",
            first?.line,
          ),
        );
      } else {
        if (layer.hunches.length > 1) {
          out.push(
            error(
              "layer.hunch.duplicate",
              file,
              "hunch",
              "a layer has exactly one hunch",
              layer.hunches[1]?.line,
            ),
          );
        }
        if (first?.kind !== "hunch") {
          out.push(
            error(
              "layer.hunch.order",
              file,
              "hunch",
              "the hunch must come first",
              layer.hunches[0]?.line,
            ),
          );
        }
        for (const hunch of layer.hunches) {
          if (hunch.reveal === undefined) {
            out.push(
              error(
                "layer.hunch.reveal",
                file,
                "hunch.reveal",
                "the hunch needs a nested `reveal` with the answer",
                hunch.line,
              ),
            );
          }
          if (hunch.prompt.length === 0) {
            out.push(
              error("layer.hunch.prompt", file, "hunch", "the hunch needs a question", hunch.line),
            );
          }
        }
      }

      // Beats.
      if (layer.beats.length < MIN_BEATS || layer.beats.length > MAX_BEATS) {
        out.push(
          error(
            "layer.beats.count",
            file,
            "beats",
            `a layer has ${MIN_BEATS} to ${MAX_BEATS} beats; this one has ${layer.beats.length}`,
            layer.beats[0]?.line ?? first?.line,
          ),
        );
      }
      const beatIds = new Set<string>();
      for (const [index, beat] of layer.beats.entries()) {
        if (beat.id === undefined) {
          out.push(
            error(
              "layer.beat.id",
              file,
              beatField(undefined, index),
              "every beat needs an id, such as `{#b1}`",
              beat.line,
            ),
          );
        } else if (beatIds.has(beat.id)) {
          out.push(
            error(
              "layer.beat.id",
              file,
              beatField(beat.id, index),
              `beat id \`${beat.id}\` is used twice in this layer`,
              beat.line,
            ),
          );
        } else {
          beatIds.add(beat.id);
        }
        if (beat.blocks.length === 0) {
          out.push(
            error(
              "layer.beat.empty",
              file,
              beatField(beat.id, index),
              "the beat is empty",
              beat.line,
            ),
          );
        }
      }

      // Cheat sheet.
      if (layer.cheatsheets.length > 1) {
        out.push(
          error(
            "layer.cheatsheet.duplicate",
            file,
            "cheatsheet",
            "a layer has at most one cheat sheet",
            layer.cheatsheets[1]?.line,
          ),
        );
      }
      const last = layer.outline[layer.outline.length - 1];
      if (layer.cheatsheets.length > 0 && last?.kind !== "cheatsheet") {
        out.push(
          error(
            "layer.cheatsheet.order",
            file,
            "cheatsheet",
            "the cheat sheet must come after the beats",
            layer.cheatsheets[0]?.line,
          ),
        );
      }
      const rowIds = new Set<string>();
      for (const sheet of layer.cheatsheets) {
        if (sheet.rows.length === 0) {
          out.push(
            error(
              "layer.cheatsheet.empty",
              file,
              "cheatsheet",
              "the cheat sheet has no rows",
              sheet.line,
            ),
          );
        }
        for (const [index, row] of sheet.rows.entries()) {
          const field =
            row.id === undefined ? `cheatsheet.row[${index}]` : `cheatsheet.row#${row.id}`;
          if (row.id === undefined || rowIds.has(row.id)) {
            out.push(
              error(
                "layer.cheatsheet.row",
                file,
                field,
                row.id === undefined
                  ? "every row needs an id, such as `{#r1}`"
                  : `row id \`${row.id}\` is used twice`,
                row.line,
              ),
            );
          } else {
            rowIds.add(row.id);
          }
          if (row.term === undefined || row.text === "") {
            out.push(
              error(
                "layer.cheatsheet.row",
                file,
                field,
                "a row needs a `term` and a definition",
                row.line,
              ),
            );
          }
        }
      }

      // Analogies.
      for (const analogy of analogiesOf(layer)) {
        if (analogy.familiar === undefined || analogy.concept === undefined) {
          out.push(
            error(
              "analogy.fields",
              file,
              "analogy",
              "an analogy needs `familiar` (the everyday thing) and `concept` attributes",
              analogy.line,
            ),
          );
        }
        if (analogy.breaks === undefined || analogy.breaks === "") {
          out.push(
            error(
              "analogy.breaks.missing",
              file,
              "analogy.breaks",
              "an analogy must say where it breaks: add `::breaks[...]`",
              analogy.line,
            ),
          );
        }
      }

      // Callouts and comparison tables are checked by their kind schemas at parse time.
    }
  }
  return out;
};
