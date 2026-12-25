import type { Job, JobLogEvent } from "@learn-rig/contract";
import { formatDuration } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { jobPending } from "../../api/queries.js";
import { progressCopy as copy } from "../../copy/progress.js";

/** Shorter waits are only the time between two stages. */
const WORTH_SAYING = 60_000;

export interface JobTimes {
  readonly work: number;
  readonly waited: number;
}

/** Milliseconds between two times; undefined when one of them isn't known. */
export const between = (start?: number | null, end?: number | null): number | undefined =>
  start == null || end == null || end < start ? undefined : end - start;

/** "3m 05s"; nothing for a time that isn't known or that took less than a second. */
export const timeText = (time: number | undefined): string[] =>
  time === undefined || time < 1000 ? [] : [formatDuration(time)];

type Timed = Pick<Job, "status" | "startedAt" | "endedAt">;

export const jobTime = (job: Timed, now: number): number | undefined =>
  between(job.startedAt, job.endedAt ?? (jobPending(job.status) ? now : null));

/** The time a build's stages ran, and the time it waited for the agent or for the course. */
export function buildTimes(
  job: Timed,
  stages: readonly Timed[],
  events: readonly JobLogEvent[],
  now: number,
): JobTimes {
  let waited = 0;
  let since: number | undefined;
  for (const event of events) {
    if (event.type !== "build_state" && event.type !== "job_end") continue;
    const at = Date.parse(event.at);
    if (since !== undefined) waited += Math.max(0, at - since);
    since = event.type === "build_state" && event.state === "waiting" ? at : undefined;
  }
  // The log of a build that broke off doesn't say when the waiting ended.
  if (since !== undefined) waited += between(since, job.endedAt ?? now) ?? 0;
  return { work: stages.reduce((sum, stage) => sum + (jobTime(stage, now) ?? 0), 0), waited };
}

export function timesText({ work, waited }: JobTimes): string {
  return waited < WORTH_SAYING
    ? copy.work(formatDuration(work))
    : copy.workAndWait(formatDuration(work), formatDuration(waited));
}

/** The time now, once a second while `live`. */
export function useNow(live: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  return now;
}
