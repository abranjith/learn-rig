import { type Diagnostic, error } from "../diagnostics.js";
import { type Gate, indexNodes } from "./context.js";

/** Bridge overlays: only for declared bridges, on authored nodes, with mapping rows and "where it breaks". */
export const bridgesGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const declared = new Set(rig.manifest.bridges.map((bridge) => bridge.id));
  const nodes = indexNodes(rig.curriculum);
  for (const content of rig.content.values()) {
    const info = nodes.get(content.folder);
    for (const overlay of content.overlays) {
      const file = overlay.file;
      if (!declared.has(overlay.bridge)) {
        out.push(
          error(
            "bridge.undeclared",
            file,
            "(file)",
            `bridge \`${overlay.bridge}\` is not declared in rig.yaml \`bridges\` (add it with \`rig bridge add\`)`,
          ),
        );
      }
      if (info?.node.role === "boss") {
        out.push(error("bridge.node.boss", file, "(file)", "boss nodes have no bridge overlays"));
      } else if (content.layers.length === 0) {
        out.push(
          error(
            "bridge.node.unauthored",
            file,
            "(file)",
            "a bridge overlay needs at least one layer on its node",
          ),
        );
      }
      const rows = overlay.mappings.flatMap((mapping) => mapping.rows);
      if (overlay.mappings.length === 0 || rows.length === 0) {
        out.push(
          error(
            "bridge.mapping.missing",
            file,
            "mapping",
            "a bridge overlay needs a `mapping` block with at least one `map` row",
            overlay.mappings[0]?.line,
          ),
        );
      }
      if (overlay.mappings.length > 1) {
        out.push(
          error(
            "bridge.mapping.duplicate",
            file,
            "mapping",
            "use one `mapping` block",
            overlay.mappings[1]?.line,
          ),
        );
      }
      const ids = new Set<string>();
      for (const [index, row] of rows.entries()) {
        const field = row.id === undefined ? `mapping.map[${index}]` : `mapping.map#${row.id}`;
        if (row.id === undefined) {
          out.push(
            error(
              "bridge.row.id",
              file,
              field,
              "every mapping row needs an id, such as `{#m1}`",
              row.line,
            ),
          );
        } else if (ids.has(row.id)) {
          out.push(
            error("bridge.row.id", file, field, `row id \`${row.id}\` is used twice`, row.line),
          );
        } else {
          ids.add(row.id);
        }
        if (row.from === undefined || row.to === undefined) {
          out.push(
            error(
              "bridge.row.fields",
              file,
              field,
              "a mapping row needs `from` and `to`",
              row.line,
            ),
          );
        }
      }
      if (overlay.breaks.length === 0 || overlay.breaks.every((section) => section.text === "")) {
        out.push(
          error(
            "bridge.breaks.missing",
            file,
            "breaks",
            "a bridge overlay must say where the comparison breaks",
            overlay.breaks[0]?.line,
          ),
        );
      }
      if (overlay.breaks.length > 1 || overlay.falseFriends.length > 1) {
        out.push(
          error(
            "bridge.body.unexpected",
            file,
            overlay.breaks.length > 1 ? "breaks" : "false-friends",
            "use each overlay section once",
            (overlay.breaks[1] ?? overlay.falseFriends[1])?.line,
          ),
        );
      }
    }
  }
  return out;
};
