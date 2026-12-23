import { readFileSync } from "node:fs";
import { parseJobLog } from "@learn-rig/contract";

/**
 * Every host a job contacted or refused, from its log alone: the pages its agent opened with the
 * page tool, and those learn-rig opened to check a proposal.
 */
export function hostsInLog(file: string): string[] {
  const { events } = parseJobLog(readFileSync(file, "utf8"));
  const hosts = events.flatMap((event) =>
    event.type === "web_page"
      ? event.hops.map(({ host }) => host)
      : event.type === "page_checked"
        ? event.hosts
        : [],
  );
  return [...new Set(hosts)].sort();
}
