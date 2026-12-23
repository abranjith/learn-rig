import { blockedSites, type Rig, rigCoverage } from "@learn-rig/contract";
import type { JobLogDraft } from "../job/log.js";
import type { RunnerEnv } from "../pipeline/context.js";
import { openPages } from "../plan/open-pages.js";

/** Recheck only pages needed by unfinished lessons. A refusal is advisory. */
export async function checkPlanned(rig: Rig, env: RunnerEnv, log: (event: JobLogDraft) => void) {
  const cutoff = env.clock().getTime() - 7 * 86400000;
  const wanted = new Map<string, Set<string>>();
  for (const track of rigCoverage(rig).tracks) {
    const phases = rig.manifest.phases.filter(
      ({ op, args }) =>
        op === "author" && !args.bridgesOnly && (!args.tracks || args.tracks.includes(track.id)),
    );
    for (const node of track.nodes) {
      if (!phases.some(({ args }) => args.level && node.levels[args.level] === "none")) continue;
      for (const { via, openedAt } of rig.content.get(node.id)?.planned ?? []) {
        if (via.type !== "web" || Date.parse(openedAt) >= cutoff) continue;
        const topics = wanted.get(via.url) ?? new Set<string>();
        topics.add(node.id);
        wanted.set(via.url, topics);
      }
    }
  }
  const pages = [...wanted].map(([url, topics]) => ({ url, topics: [...topics] }));
  const results = await openPages(
    pages,
    {
      openPage: (url) =>
        env.openPage(url, {
          domains: rig.manifest.sourcePolicy.web.domains,
          blocked: blockedSites(rig),
          ...(env.signal ? { signal: env.signal } : {}),
        }),
    },
    { taskId: "build", clock: env.clock, signal: env.signal, log },
  );
  return pages.flatMap(({ url, topics }) => {
    const check = results.get(url);
    return check && "problem" in check
      ? [`${topics.join(", ")} could not open ${url} (${check.problem.message})`]
      : [];
  });
}
