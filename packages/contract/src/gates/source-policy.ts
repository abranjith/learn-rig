import { type Diagnostic, error } from "../diagnostics.js";
import type { Gate } from "./context.js";

/** True when `host` is `domain` or one of its subdomains. */
export function hostAllowed(host: string, domains: readonly string[]): boolean {
  const lower = host.toLowerCase().replace(/\.$/, "");
  return domains.some((domain) => lower === domain || lower.endsWith(`.${domain}`));
}

/**
 * Defense in depth (plan §6): every recorded source must be one the rig's policy allows. The
 * agent sandbox enforces this before the run; this gate checks the result after it.
 */
export const sourcePolicyGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const policy = rig.manifest.sourcePolicy;
  for (const content of rig.content.values()) {
    for (const record of content.sources) {
      const via = record.via;
      const base = `records[${record.index}].via`;
      if (via.type === "web") {
        let host: string | undefined;
        try {
          host = new URL(via.url).hostname;
        } catch {
          host = undefined;
        }
        if (host === undefined || !hostAllowed(host, policy.web.domains)) {
          out.push(
            error(
              "source.policy.domain",
              record.file,
              `${base}.url`,
              `${host ?? via.url} is not among the policy's web domains (${policy.web.domains.join(", ") || "none"})`,
              rig.locate(record.file, ["records", record.index, "via", "url"]),
            ),
          );
        }
      } else {
        const allowed = via.type === "mcp" ? policy.mcp : policy.local;
        if (!allowed.includes(via.source)) {
          out.push(
            error(
              "source.policy.id",
              record.file,
              `${base}.source`,
              `${via.type} source \`${via.source}\` is not in the rig's source policy`,
              rig.locate(record.file, ["records", record.index, "via", "source"]),
            ),
          );
        }
      }
    }
  }
  return out;
};
