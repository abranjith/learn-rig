import {
  blockedSites,
  courseWebAccess,
  hostAllowed,
  MAX_SITE_REQUESTS,
  type Rig,
  type SiteRequest,
  siteRequestSchema,
} from "@learn-rig/contract";
import { isMap, isScalar, isSeq, parseDocument, stringify } from "yaml";
import type { OpContext } from "../ops/types.js";

/** Requests are optional suggestions. Never reject a lesson for malformed suggestions. */
export function siteRequests(
  rig: Rig,
  node: string,
  depth: string,
  text: string | undefined,
  logger: OpContext["logger"],
): SiteRequest[] {
  if (text === undefined) return [];
  const bad = () => logger.debug({ node, depth }, "ignored an invalid site request");
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    bad();
    return [];
  }
  if (!Array.isArray(input)) {
    bad();
    return [];
  }
  const pages = courseWebAccess(rig) === "provided";
  const seen = new Set<string>();
  const requests: SiteRequest[] = [];
  const content = rig.content.get(node);
  const available =
    MAX_SITE_REQUESTS - (content?.requests.filter((r) => r.depth !== depth).length ?? 0);
  if (input.length > 5) bad();
  for (const item of input.slice(0, 5)) {
    if (requests.length >= available) break;
    if (!item || typeof item !== "object" || "depth" in item) {
      bad();
      continue;
    }
    const parsed = siteRequestSchema.safeParse({ ...item, depth });
    if (
      !parsed.success ||
      pages !== "page" in parsed.data ||
      !parsed.data.reason.trim() ||
      /[\p{Cc}\p{Zl}\p{Zp}]/u.test(parsed.data.reason)
    ) {
      bad();
      continue;
    }
    const request = parsed.data;
    const url = "page" in request ? new URL(request.page) : undefined;
    const host = "site" in request ? request.site.toLowerCase() : (url?.hostname ?? "");
    if (!host.includes(".") || hostAllowed(host, blockedSites(rig))) {
      bad();
      continue;
    }
    if (url) url.hash = "";
    const target = url?.href ?? host;
    if (seen.has(target)) continue;
    if (
      url
        ? content?.planned.some(({ via }) => via.type === "web" && via.url === target)
        : hostAllowed(host, rig.manifest.sourcePolicy.web.domains)
    )
      continue;
    seen.add(target);
    requests.push({
      depth,
      reason: request.reason.trim(),
      ...(pages ? { page: target } : { site: target }),
    });
  }
  return requests;
}

/** Replace just the rewritten depths. Unanswered requests at other depths survive. */
export function replaceRequests(
  text: string | undefined,
  depths: readonly string[],
  requests: readonly SiteRequest[],
) {
  const doc = parseDocument(text ?? "records: []\n");
  const current = (doc.toJS() as { requests?: SiteRequest[] }).requests ?? [];
  const next = [...current.filter((r) => !depths.includes(r.depth)), ...requests];
  if (JSON.stringify(current) === JSON.stringify(next)) return text;
  if (text && isMap(doc.contents) && !doc.contents.flow) {
    const pair = doc.contents.items.find(({ key }) => isScalar(key) && key.value === "requests");
    const start = pair && isScalar(pair.key) ? pair.key.range?.[0] : text.length;
    const end = pair && isSeq(pair.value) ? pair.value.range?.[1] : text.length;
    if (start !== undefined && end !== undefined) {
      const block = next.length ? stringify({ requests: next }, { lineWidth: 0 }) : "";
      const candidate =
        text.slice(0, start) +
        (start && text[start - 1] !== "\n" ? "\n" : "") +
        block +
        text.slice(end);
      const check = parseDocument(candidate);
      const original = doc.toJS();
      if (next.length) original.requests = next;
      else delete original.requests;
      if (!check.errors.length && JSON.stringify(check.toJS()) === JSON.stringify(original))
        return candidate;
    }
  }
  if (next.length) doc.set("requests", next);
  else doc.delete("requests");
  return doc.toString({ lineWidth: 0 });
}
