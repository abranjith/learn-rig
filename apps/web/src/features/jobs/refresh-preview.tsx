import {
  type Job,
  type JobLogEvent,
  type JobRequest,
  jobRequestSchema,
  levelIndex,
  type RefreshPlan,
  type RigDetail,
  type SourceVia,
} from "@learn-rig/contract";
import { Button, ChangeGroup, ChangeItem, ChangeList, Heading, Text } from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId, useRef } from "react";
import { useNavigate } from "react-router";
import { jobPending, useNewestRefresh, useStartJob } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import { depthLabel } from "../../copy/depth.js";
import { refreshCopy as copy } from "../../copy/refresh.js";
import * as paths from "../../routes/paths.js";
import type { AvailableRig } from "../course/types.js";
import { ErrorView } from "../shell/error-view.js";
import { readJobEvents } from "./stream.js";

type Units = RefreshPlan["leftAlone"][number];
type RefreshRequest = Extract<JobRequest, { op: "refresh" }>;

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export const refreshPlanIn = (events: readonly JobLogEvent[]): RefreshPlan | undefined =>
  events.findLast((event) => event.type === "refresh_plan");

const flagsOf = ({ args }: Pick<Job, "args">): Record<string, unknown> =>
  typeof args.flags === "object" && args.flags !== null
    ? (args.flags as Record<string, unknown>)
    : {};

/** The task only looked: it could not rewrite anything. */
const isCheck = (job: Pick<Job, "args">) =>
  job.args.checkOnly === true || job.args.dryRun === true || flagsOf(job).dryRun === true;

/** The task was to rewrite a list that no longer was the one the learner agreed to. */
export function isStaleRefresh(
  job: Pick<Job, "op" | "status" | "args">,
  events: readonly JobLogEvent[],
): boolean {
  const plan = refreshPlanIn(events);
  return (
    job.op === "refresh" &&
    job.status === "failed" &&
    typeof job.args.expect === "string" &&
    plan !== undefined &&
    plan.digest !== job.args.expect
  );
}

/** The next task for the scope of an earlier one, with the same options. */
export function followUp(
  job: Pick<Job, "rigUuid" | "args">,
  next: { checkOnly: true } | { expect: string },
): RefreshRequest | undefined {
  const { track, node, includeUnreadable, limit } = job.args;
  const { dryRun: _dryRun, ...flags } = flagsOf(job);
  const parsed = jobRequestSchema.safeParse({
    op: "refresh",
    rig: job.rigUuid,
    args: { track, node, includeUnreadable, limit, ...next },
    ...(Object.keys(flags).length === 0 ? {} : { flags }),
  }).data;
  return parsed?.op === "refresh" ? parsed : undefined;
}

export function sourceName(via: SourceVia): string {
  if (via.type === "local") return via.path;
  if (via.type === "mcp") return `${via.source} · ${via.tool}`;
  const { host, pathname } = new URL(via.url);
  return `${host}${pathname === "/" ? "" : pathname}`;
}

/** Names of what a refresh lists by id. An id nobody knows any more is shown as words. */
function courseNames(course: AvailableRig | undefined) {
  const levels = course?.manifest.levels ?? [];
  const tracks = course?.curriculum.tracks ?? [];
  const words = (id: string) => id.replaceAll("-", " ");
  return {
    topic: (id: string) =>
      tracks.flatMap(({ nodes }) => nodes).find((node) => node.id === id)?.title ?? words(id),
    chapter: (id: string) => tracks.find(({ nodes }) => nodes.some((node) => node.id === id)),
    units: ({ levels: ids, bridges }: Units) =>
      [
        ...ids.map((id) => depthLabel(levels, levelIndex(id) ?? 0)),
        ...bridges.map((id) =>
          copy.comparison(
            course?.manifest.bridges.find((bridge) => bridge.id === id)?.label ?? words(id),
          ),
        ),
      ].join(" · "),
  };
}
type Names = ReturnType<typeof courseNames>;

function Rewrites({ rewrite, names }: { rewrite: RefreshPlan["rewrite"]; names: Names }) {
  const groups = new Map<string, { title: string; items: (typeof rewrite)[number][] }>();
  for (const item of rewrite) {
    const chapter = names.chapter(item.node);
    const key = chapter?.id ?? "";
    const group = groups.get(key) ?? { title: chapter?.title ?? names.topic(item.node), items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return (
    <ChangeList label={copy.rewrite}>
      {[...groups].map(([id, { title, items }]) => (
        <ChangeGroup
          key={id}
          title={title}
          count={copy.topics(items.length)}
          defaultOpen={groups.size === 1}
        >
          {items.map((item) => (
            <ChangeItem key={item.node} title={names.topic(item.node)} detail={names.units(item)}>
              {item.checkedByPerson.length > 0 && <Text size="sm">{copy.checkedByPerson}</Text>}
            </ChangeItem>
          ))}
        </ChangeGroup>
      ))}
    </ChangeList>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Heading level={3}>{title}</Heading>
      {children}
    </div>
  );
}

/** The button for the next task, which opens the page of that task. */
function StartRefresh({
  job,
  next,
  children,
}: {
  job: Job;
  next: Parameters<typeof followUp>[1];
  children: ReactNode;
}) {
  const start = useStartJob();
  const navigate = useNavigate();
  /** A second click can come before the first one has disabled the button. */
  const asking = useRef(false);
  const request = followUp(job, next);
  if (!request) return null;
  return (
    <>
      <Button
        disabled={start.isPending}
        onClick={() => {
          if (asking.current) return;
          asking.current = true;
          start.mutate(request, {
            onSuccess: ({ id }) => void navigate(paths.activityTask(id)),
            onSettled: () => {
              asking.current = false;
            },
          });
        }}
      >
        {children}
      </Button>
      {start.error && <ErrorView error={start.error} />}
    </>
  );
}

/** What a check of the sources found, and the only button that rewrites lessons because of it. */
export function RefreshPreview({
  job,
  events,
  course: detail,
}: {
  job: Job;
  events: readonly JobLogEvent[];
  course: RigDetail | undefined;
}) {
  const id = useId();
  const plan = refreshPlanIn(events);
  const ended = job.op === "refresh" && job.rigUuid !== null && !jobPending(job.status);
  const newest = useNewestRefresh(job.rigUuid ?? "", ended).data;
  if (!ended || !plan) return null;
  const isNewest = newest?.id === job.id;
  if (isStaleRefresh(job, events))
    return (
      <section aria-labelledby={id} className="space-y-3">
        <Heading level={2} id={id}>
          {copy.heading}
        </Heading>
        <Text role="alert">{copy.stale}</Text>
        {isNewest && (
          <StartRefresh job={job} next={{ checkOnly: true }}>
            {copy.checkAgain}
          </StartRefresh>
        )}
      </section>
    );
  if (!isCheck(job) || job.status !== "succeeded") return null;
  const { checked, unchanged, changed, unreadable, rewrite, leftAlone } = plan;
  const names = courseNames(detail?.availability === "available" ? detail : undefined);
  const lessons = rewrite.flatMap(({ levels }) => levels).length;
  const comparisons = rewrite.flatMap(({ bridges }) => bridges).length;
  return (
    <section aria-labelledby={id} className="space-y-4">
      <Heading level={2} id={id}>
        {copy.heading}
      </Heading>
      <Text tone="muted">{copy.counts(checked, unchanged, changed.length, unreadable.length)}</Text>
      {changed.length + unreadable.length + rewrite.length === 0 && (
        <Text>{copy.nothingChanged}</Text>
      )}
      {changed.length > 0 && (
        <Section title={copy.changed}>
          <ul className="list-disc space-y-1 pl-5">
            {changed.map(({ node, recordId, via, fetchedAt }) => (
              <li key={`${node}/${recordId}`} className="wrap-anywhere">
                {copy.lastRead(sourceName(via), day.format(new Date(fetchedAt)))}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {rewrite.length > 0 && (
        <Section title={copy.rewrite}>
          <Rewrites rewrite={rewrite} names={names} />
        </Section>
      )}
      {unreadable.length > 0 && (
        <Section title={copy.unreadable}>
          <ul className="list-disc space-y-1 pl-5">
            {unreadable.map(({ node, recordId, via, code }) => (
              <li key={`${node}/${recordId}`} className="wrap-anywhere">
                {copy.unreadableSource(sourceName(via), code)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {leftAlone.length > 0 && (
        <Section title={copy.leftAlone}>
          <Text>{unreadable.length > 0 ? copy.leftAloneHint : copy.leftForLater}</Text>
          <ul className="list-disc space-y-1 pl-5">
            {leftAlone.map((item) => (
              <li key={item.node} className="wrap-anywhere">
                {names.topic(item.node)}: {names.units(item)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {rewrite.length > 0 && isNewest && (
        <div className="space-y-2">
          <Text>{copy.nothingYet}</Text>
          <Text size="sm" tone="muted">
            {activityCopy.costHint}
          </Text>
          <StartRefresh job={job} next={{ expect: plan.digest }}>
            {copy.start(lessons, comparisons)}
          </StartRefresh>
        </div>
      )}
    </section>
  );
}

/** In Course tools: the newest check, as long as it still waits for the learner. */
export function WaitingRefresh({ course }: { course: AvailableRig }) {
  const job = useNewestRefresh(course.uuid, true).data;
  const ended = job !== undefined && !jobPending(job.status);
  const events = useQuery({
    queryKey: ["refresh-log", job?.id],
    queryFn: ({ signal }) => readJobEvents(job?.id ?? "", signal),
    enabled: ended,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  }).data;
  if (!job || !events) return null;
  const waits = isStaleRefresh(job, events) || (refreshPlanIn(events)?.rewrite.length ?? 0) > 0;
  return waits ? <RefreshPreview job={job} events={events} course={course} /> : null;
}
