import { type Diagnostic, error } from "../diagnostics.js";
import { isSearchTool } from "../web-address.js";
import type { Gate } from "./context.js";

/** True for a relative path inside a source folder: forward slashes, no `..`, not absolute. */
export function isSafeRelativePath(path: string): boolean {
  if (
    path.includes("\\") ||
    path.startsWith("/") ||
    /^[A-Za-z]:/.test(path) ||
    path.includes("\0")
  ) {
    return false;
  }
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/** Shape rules for source records that their exportable schema cannot express. */
export const sourcesGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  for (const content of rig.content.values()) {
    const ids = new Set<string>();
    for (const record of content.sources) {
      const at = (key: string, ...rest: string[]) => ({
        field: `records[${record.index}].${[key, ...rest].join(".")}`,
        line: rig.locate(record.file, ["records", record.index, key, ...rest]),
      });
      if (ids.has(record.id)) {
        const { field, line } = at("id");
        out.push(
          error(
            "id.duplicate",
            record.file,
            field,
            `source id \`${record.id}\` is used twice`,
            line,
          ),
        );
      }
      ids.add(record.id);
      const via = record.via;
      if (via.type === "local" && !isSafeRelativePath(via.path)) {
        const { field, line } = at("via", "path");
        out.push(
          error(
            "source.path",
            record.file,
            field,
            "a local source path must be relative to its source folder, with forward slashes and no `..`",
            line,
          ),
        );
      }
      if (via.type === "web") {
        if (!via.url.startsWith("https://")) {
          const { field, line } = at("via", "url");
          out.push(error("source.url", record.file, field, "web sources must use https", line));
        }
        if (isSearchTool(via.tool)) {
          const { field, line } = at("via", "tool");
          out.push(
            error(
              "source.search-result",
              record.file,
              field,
              "search results are never source records; record the page that was fetched",
              line,
            ),
          );
        }
      }
    }
  }
  return out;
};
