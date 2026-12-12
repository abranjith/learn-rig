import { type Diagnostic, error, warning } from "../diagnostics.js";
import type { LinkRef } from "../markdown/parse.js";
import { type Gate, indexNodes, layerAt, nodeAliases } from "./context.js";

const NODE_LINK = /^node:([^/#?]+)(?:\/L(\d+))?$/;

/** Internal links (`node:<id>`, `node:<id>/L<n>`) resolve; external links are https or mailto. */
export const linksGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const nodes = indexNodes(rig.curriculum);
  const aliases = nodeAliases(rig.curriculum);
  const check = (file: string, link: LinkRef) => {
    const url = link.url.trim();
    if (url.startsWith("node:")) {
      const match = NODE_LINK.exec(url);
      const id = match?.[1];
      if (match === null || id === undefined) {
        out.push(
          error(
            "link.broken",
            file,
            "link",
            `\`${url}\` is not a valid node link (use node:<id> or node:<id>/L<n>)`,
            link.line,
          ),
        );
        return;
      }
      const current = nodes.has(id) ? id : aliases.get(id);
      const info = current === undefined ? undefined : nodes.get(current);
      if (info === undefined || current === undefined) {
        out.push(error("link.broken", file, "link", `link to unknown node \`${id}\``, link.line));
        return;
      }
      if (current !== id) {
        out.push(
          warning(
            "link.alias",
            file,
            "link",
            `\`${id}\` was renamed; link to \`${current}\``,
            link.line,
          ),
        );
      }
      if (info.retired) {
        out.push(
          warning("link.retired", file, "link", `node \`${current}\` is retired`, link.line),
        );
      }
      if (
        match[2] !== undefined &&
        layerAt(rig.content.get(current), Number(match[2])) === undefined
      ) {
        out.push(
          warning(
            "link.level.missing",
            file,
            "link",
            `node \`${current}\` has no L${match[2]} layer yet`,
            link.line,
          ),
        );
      }
      return;
    }
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
    if (scheme === undefined || scheme === "file") {
      out.push(
        error(
          "link.local",
          file,
          "link",
          `\`${url}\`: rig content never links to files or paths`,
          link.line,
        ),
      );
    } else if (scheme !== "https" && scheme !== "mailto") {
      out.push(
        error(
          "link.scheme",
          file,
          "link",
          `\`${url}\`: external links must use https or mailto`,
          link.line,
        ),
      );
    }
  };
  for (const content of rig.content.values()) {
    for (const layer of content.layers) {
      for (const link of layer.links) {
        check(layer.file, link);
      }
    }
    for (const overlay of content.overlays) {
      for (const link of overlay.links) {
        check(overlay.file, link);
      }
    }
  }
  return out;
};
