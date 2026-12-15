import { type Diagnostic, error, warning } from "../diagnostics.js";
import { beatField } from "../markdown/layer.js";
import type { Gate } from "./context.js";

interface Citing {
  readonly file: string;
  readonly field: string;
  readonly line: number | undefined;
  readonly cite: readonly string[];
  readonly what: string;
}

/**
 * Plan §7: every factual claim points to a recorded source. In `required` mode every beat,
 * mapping row and cheat-sheet row cites at least one source; in both modes every citation must
 * resolve to a source record of the same node (decision D4). The hunch and analogies are exempt.
 */
export const citationsGate: Gate = (rig, context) => {
  const out: Diagnostic[] = [];
  const required = rig.manifest.citations === "required";
  for (const content of rig.content.values()) {
    const known = new Set(content.sources.map((record) => record.id));
    const recorded = context.recordedSourceIds?.get(content.folder);
    const stale = context.staleSourceIds?.get(content.folder);
    const files: { file: string; listed: readonly string[] | undefined; citing: Citing[] }[] = [];
    for (const layer of content.layers) {
      const citing: Citing[] = layer.beats.map((beat, index) => ({
        file: layer.file,
        field: `${beatField(beat.id, index)}.cite`,
        line: beat.line,
        cite: beat.cite,
        what: "beat",
      }));
      for (const sheet of layer.cheatsheets) {
        for (const [index, row] of sheet.rows.entries()) {
          citing.push({
            file: layer.file,
            field: `${row.id === undefined ? `cheatsheet.row[${index}]` : `cheatsheet.row#${row.id}`}.cite`,
            line: row.line,
            cite: row.cite,
            what: "cheat-sheet row",
          });
        }
      }
      files.push({ file: layer.file, listed: layer.meta?.sources, citing });
    }
    for (const overlay of content.overlays) {
      const citing: Citing[] = overlay.mappings
        .flatMap((mapping) => mapping.rows)
        .map((row, index) => ({
          file: overlay.file,
          field: `${row.id === undefined ? `mapping.map[${index}]` : `mapping.map#${row.id}`}.cite`,
          line: row.line,
          cite: row.cite,
          what: "mapping row",
        }));
      files.push({ file: overlay.file, listed: overlay.meta?.sources, citing });
    }

    for (const { file, listed, citing } of files) {
      const listedSet = new Set(listed ?? []);
      for (const [index, id] of (listed ?? []).entries()) {
        if (!known.has(id)) {
          out.push(
            error(
              "citation.unknown",
              file,
              `sources[${index}]`,
              `source \`${id}\` is not in nodes/${content.folder}/sources.yaml`,
              rig.locate(file, ["sources", index]),
            ),
          );
        }
      }
      for (const claim of citing) {
        if (claim.cite.length === 0) {
          if (required) {
            out.push(
              error(
                "citation.missing",
                claim.file,
                claim.field,
                `this ${claim.what} cites no source; add \`cite="<source id>"\` (the rig requires citations)`,
                claim.line,
              ),
            );
          }
          continue;
        }
        for (const id of claim.cite) {
          if (!known.has(id)) {
            out.push(
              error(
                "citation.unknown",
                claim.file,
                claim.field,
                `source \`${id}\` is not in nodes/${content.folder}/sources.yaml`,
                claim.line,
              ),
            );
          } else if (recorded !== undefined && !recorded.has(id)) {
            out.push(
              error(
                stale?.has(id) ? "source.unrecorded" : "citation.unrecorded",
                claim.file,
                claim.field,
                `source \`${id}\` was not recorded in this task or carried over from the previous version`,
                claim.line,
              ),
            );
          }
          if (listed !== undefined && !listedSet.has(id)) {
            out.push(
              warning(
                "citation.unlisted",
                claim.file,
                claim.field,
                `source \`${id}\` is cited but missing from the front matter \`sources\` list`,
                claim.line,
              ),
            );
          }
        }
      }
    }
  }
  return out;
};
