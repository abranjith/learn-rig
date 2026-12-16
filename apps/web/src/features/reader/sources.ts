import type { LayerResponse } from "@learn-rig/contract";
import { type SourceEntry, safeHttpsUrl } from "@learn-rig/ui";

export function sourceEntry(source: LayerResponse["sources"][number]): SourceEntry {
  const { id, via, fetchedAt } = source;
  const common = { id, kind: via.type, fetchedAt };
  switch (via.type) {
    case "web": {
      const href = safeHttpsUrl(source.url);
      const url = href ? new URL(href) : undefined;
      return {
        ...common,
        title: url ? `${url.host}${url.pathname}` : (source.label ?? id),
        ...(href ? { href } : {}),
        ...(source.section ? { location: source.section } : {}),
      };
    }
    case "mcp":
      return { ...common, title: `${id} · ${via.tool}`, location: source.section ?? via.source };
    case "local":
      return {
        ...common,
        title: source.label ?? via.source,
        ...(source.section ? { location: source.section } : {}),
      };
  }
}
