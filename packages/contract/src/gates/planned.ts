import { viaKey } from "../curriculum/planned.js";
import { type Diagnostic, error, warning } from "../diagnostics.js";
import { isSearchTool, plannedUrlProblem } from "../web-address.js";
import type { Gate } from "./context.js";
import { isSafeRelativePath } from "./sources.js";

/**
 * Planned sources and site requests (Rig Contract 1.3). A planned page outside the policy's web
 * domains is not a problem, because its site waits for approval; nor are topics with too few
 * sources. `rig plan` shows both.
 */
export const plannedGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const policy = rig.manifest.sourcePolicy;
  const bridges = new Set(rig.manifest.bridges.map((bridge) => bridge.id));
  for (const content of rig.content.values()) {
    const ids = new Set<string>();
    const reads = new Set<string>();
    for (const source of content.planned) {
      const { via } = source;
      const report = (make: typeof error, code: string, path: readonly string[], message: string) =>
        out.push(
          make(
            code,
            source.file,
            [`planned[${source.index}]`, ...path].join("."),
            message,
            rig.locate(source.file, ["planned", source.index, ...path]),
          ),
        );
      if (ids.has(source.id)) {
        report(
          error,
          "planned.id.duplicate",
          ["id"],
          `planned source id \`${source.id}\` is used twice`,
        );
      }
      ids.add(source.id);
      if (via.type === "web") {
        const problem = isSearchTool(via.tool)
          ? "must be a page, not a list of search results"
          : plannedUrlProblem(via.url);
        if (problem !== undefined) {
          report(error, "planned.url", ["via", "url"], `a planned page ${problem}`);
        }
      } else {
        if (via.type === "local" && !isSafeRelativePath(via.path)) {
          report(
            error,
            "planned.path",
            ["via", "path"],
            "a planned file's path must be relative to its source folder, with forward slashes and no `..`",
          );
        }
        if (!(via.type === "mcp" ? policy.mcp : policy.local).includes(via.source)) {
          report(
            error,
            "planned.policy.id",
            ["via", "source"],
            `${via.type} source \`${via.source}\` is not in the rig's source policy`,
          );
        }
      }
      if (source.bridge !== undefined && !bridges.has(source.bridge)) {
        report(error, "planned.bridge", ["bridge"], `bridge \`${source.bridge}\` is not declared`);
      }
      const key = viaKey(via);
      if (reads.has(key)) {
        report(warning, "planned.duplicate", ["via"], "this source is planned twice for the topic");
      }
      reads.add(key);
    }
    const asked = new Set<string>();
    for (const request of content.requests) {
      const target = "site" in request ? request.site : request.page;
      const key = `${request.depth} ${target}`;
      if (asked.has(key)) {
        out.push(
          warning(
            "request.duplicate",
            request.file,
            `requests[${request.index}]`,
            `\`${target}\` is requested twice for ${request.depth}`,
            rig.locate(request.file, ["requests", request.index]),
          ),
        );
      }
      asked.add(key);
    }
  }
  return out;
};
