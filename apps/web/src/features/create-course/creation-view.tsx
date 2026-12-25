import {
  initialWorkState,
  type Job,
  type JobLogEvent,
  type RigDetail,
  reduceWork,
  type WorkNow,
  workNow,
} from "@learn-rig/contract";
import { Button, Heading, Skeleton, StepList, type StepListItem, Text } from "@learn-rig/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ApiError } from "../../api/client.js";
import {
  fetchChildJobs,
  jobPending,
  rigListKey,
  rigQuery,
  useCancelJob,
  useChildJobs,
  useStartJob,
} from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import { cli } from "../../copy/cli.js";
import { createCopy as copy, reasonText } from "../../copy/create.js";
import { clearNewCourseDraft, readNewCourseDraft } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";
import { chapterTitle, nowFromWork, nowText, SteadyLine } from "../build/now-line.js";
import { useJobOutput } from "../jobs/job-output.js";
import { useOpenStep } from "../jobs/open-step.js";
import { BackLink, HowItRuns, Technical } from "../jobs/page-sections.js";
import { stageDetail, undoStageText } from "../jobs/stages.js";
import { StageBody } from "../jobs/steps.js";
import { readJobEvents, useJobStream } from "../jobs/stream.js";
import { useNow } from "../jobs/times.js";
import { FindSourcesButton } from "../plan/find-sources.js";
import { ErrorView } from "../shell/error-view.js";
import { SessionExpired } from "../shell/session-expired.js";
import { useShowToast } from "../shell/toast-provider.js";
import {
  type CreationState,
  creationStages,
  creationState,
  type LoggedJob,
  type Stage,
} from "./creation-state.js";
import { isDraftOf } from "./model.js";

interface CreationLogs {
  readonly own: readonly JobLogEvent[];
  readonly jobs: readonly Job[];
  readonly events: ReadonlyMap<string, readonly JobLogEvent[]>;
}

/** The jobs inside the task. While it runs, only the current one has a log here. */
function useCreationJobs(job: Job, stream: ReturnType<typeof useJobStream>) {
  const running = jobPending(job.status);
  const list = useChildJobs(job.id, { enabled: running, live: running }).data;
  const finished = list?.filter(({ status }) => !jobPending(status)) ?? [];
  // Each log is read once its job has ended; the stream only has the one that runs.
  const logs = useQuery<CreationLogs>({
    queryKey: ["creation-logs", job.id, job.status, running ? finished.map(({ id }) => id) : []],
    enabled: !running || finished.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    placeholderData: (previous) => previous,
    queryFn: async ({ signal }) => {
      // The list from before the end may lack the last job.
      const jobs = running ? finished : await fetchChildJobs(job.id, signal);
      const read = async ({ id }: Job) => [id, await readJobEvents(id, signal)] as const;
      const [own, events] = await Promise.all([
        running ? [] : readJobEvents(job.id, signal),
        Promise.all(jobs.map(read)),
      ]);
      return { own, jobs, events: new Map(events) };
    },
  });
  const live = stream.child;
  const settled = running || logs.isError || (logs.isSuccess && !logs.isPlaceholderData);
  const jobs = running || !settled ? (list ?? []) : (logs.data?.jobs ?? list ?? []);
  const children: LoggedJob[] = jobs.map((child) => ({
    job: child,
    events: logs.data?.events.get(child.id) ?? (live?.job.id === child.id ? live.events : []),
  }));
  // The stream can be ahead of the list.
  if (live && !jobs.some(({ id }) => id === live.job.id)) children.push(live);
  return {
    children,
    own: logs.data?.own.length ? logs.data.own : stream.events,
    /** False while the logs that say why a task ended are still on their way. */
    settled,
  };
}

/** What is happening now, in one line. */
function nowLine(now: WorkNow | undefined, course: RigDetail | undefined): string | undefined {
  if (!now) return undefined;
  if (!now.scope.startsWith("track:")) return copy.planning[now.action];
  const state = nowFromWork(now, course);
  return nowText({ ...state, topic: chapterTitle(now.scope, course) ?? state.topic });
}

/** The stages as steps; each one with a job of its own opens to show what was done. */
function stageSteps(
  job: Job,
  stages: readonly Stage[],
  course: RigDetail | undefined,
  now: number,
  step: string | undefined,
): StepListItem[] {
  const busy = jobPending(job.status);
  return stages.map(({ id, state, done, total, child }) => ({
    id: child?.job.id ?? id,
    state,
    label: copy.stage[id],
    detail: [
      ...(done !== undefined && total !== undefined ? [copy.chapters(done, total)] : []),
      ...(child ? [stageDetail({ ...child.job, progress: undefined }, now)] : []),
    ]
      .filter(Boolean)
      .join(" · "),
    open: child?.job.id === step && step !== undefined,
    body: child && (
      <StageBody
        job={child.job}
        events={child.events.length > 0 ? child.events : undefined}
        course={course}
        busy={busy}
        undo={undoStageText}
      />
    ),
  }));
}

/** The words for a task that has ended. */
function describeEnd(state: CreationState, hasCourse: boolean, hasDraft: boolean) {
  const lines: string[] = [];
  let title: string;
  switch (state.kind) {
    case "running":
    case "ready":
      return { title: copy.readyTitle, lines: [copy.readyHint] };
    case "chapters_failed":
      return {
        title: copy.chaptersFailed(state.chapters.length),
        lines: [copy.chaptersFailedHint],
      };
    case "stopped":
      title = copy.stopped;
      break;
    case "interrupted":
      title = copy.interrupted;
      lines.push(hasCourse ? copy.interruptedKept : copy.interruptedNoCourse);
      break;
    case "failed":
      title = hasCourse ? copy.failedKept : copy.failedNoCourse;
      break;
  }
  lines.push(hasCourse ? copy.kept : copy.noCourse);
  if (!hasCourse && hasDraft) lines.push(copy.draftKept);
  return { title, lines };
}

function Reason({ state }: { state: Extract<CreationState, { kind: "failed" }> }) {
  return (
    <div className="space-y-2">
      <Text>{reasonText(state.reason)}</Text>
      {state.reason === "git_identity" && (
        <ul className="space-y-1">
          {cli.gitIdentity.map((command) => (
            <li key={command}>
              <code className="break-words">{command}</code>
            </li>
          ))}
        </ul>
      )}
      {state.items.length > 0 && (
        <ul className="list-disc space-y-1 pl-5">
          {state.items.map((item) => (
            <li key={item} className="break-all">
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The page of a task that creates a course: its research, then the way to the plan. */
export function CreationPage({ job }: { job: Job }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const showToast = useShowToast();
  const cancel = useCancelJob();
  const retry = useStartJob();
  const output = useJobOutput();
  const stream = useJobStream(job.id, output);
  const { children, own, settled } = useCreationJobs(job, stream);
  const { step, setStep } = useOpenStep();
  const { rigUuid } = job;
  const course = useQuery({ ...rigQuery(rigUuid ?? ""), enabled: rigUuid !== null }).data;
  const running = jobPending(job.status);
  const time = useNow(running);
  const state = creationState(job, own, children);
  const stages = creationStages(job, children);
  const steps = stageSteps(job, stages, course, time, step);
  const ready = state.kind === "ready";
  const [hasDraft] = useState(() => isDraftOf(readNewCourseDraft(), job.args.id));
  const name = course?.title ?? String(job.args.id ?? job.rigId ?? "");
  const current = stream.child?.events;
  const now = useMemo(
    () => current && workNow(current.reduce(reduceWork, initialWorkState)),
    [current],
  );

  // The course exists: its answers are no longer needed, and Home can show it.
  useEffect(() => {
    if (rigUuid === null) return;
    if (isDraftOf(readNewCourseDraft(), job.args.id)) clearNewCourseDraft();
    void client.invalidateQueries({ queryKey: rigListKey });
  }, [client, rigUuid, job.args.id]);

  // Only a page that saw the task run moves on by itself, so Back never bounces.
  const sawRunning = useRef(false);
  if (running) sawRunning.current = true;
  const titleId = useId();
  const ended = !running && settled;
  useEffect(() => {
    if (!ended || !sawRunning.current) return;
    sawRunning.current = false;
    if (ready && rigUuid !== null) {
      void client.invalidateQueries({ queryKey: ["plan", rigUuid] });
      showToast({ message: copy.ready });
      void navigate(paths.coursePlan(rigUuid), { replace: true });
    } else document.getElementById(titleId)?.focus();
  }, [ended, ready, rigUuid, client, navigate, showToast, titleId]);

  if (stream.lastError instanceof ApiError && stream.lastError.status === 401)
    return <SessionExpired />;
  const back = <BackLink job={job} course={course} />;
  const list = <StepList label={copy.stages} steps={steps} onOpenChange={setStep} />;
  const sections = (
    <div className="space-y-3">
      <HowItRuns job={job} logs={[own, ...children.map(({ events }) => events)]} ended={[]} />
      <Technical {...{ job, stream, output }} />
    </div>
  );
  if (running)
    return (
      <>
        {back}
        <Heading level={1} className="break-words">
          {copy.creating(name)}
        </Heading>
        <Text>{copy.canLeave}</Text>
        {list}
        <div role="status">
          <SteadyLine text={nowLine(now, course) ?? ""} />
        </div>
        {cancel.error && <ErrorView error={cancel.error} />}
        <Button
          variant="outline"
          className="w-full sm:w-auto"
          disabled={cancel.isPending || cancel.isSuccess}
          onClick={() => cancel.mutate(job.id)}
        >
          {copy.stop}
        </Button>
        {sections}
      </>
    );
  if (!settled && state.kind === "failed")
    return <Skeleton className="h-40" aria-label={activityCopy.loadingTask} />;

  const end = describeEnd(state, rigUuid !== null, hasDraft);
  return (
    <>
      {back}
      <div className="space-y-1">
        <Heading level={1} id={titleId} tabIndex={-1} className="outline-none">
          {end.title}
        </Heading>
        <Text tone="muted" className="break-words">
          {name}
        </Text>
      </div>
      {state.kind === "failed" && <Reason state={state} />}
      <Text>{end.lines.join(" ")}</Text>
      {retry.error && <ErrorView error={retry.error} />}
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center">
        <Button asChild className="w-full sm:w-auto">
          {rigUuid === null ? (
            <Link to={paths.createCourse()}>{copy.backToForm}</Link>
          ) : (
            <Link to={paths.coursePlan(rigUuid)}>{copy.openPlan}</Link>
          )}
        </Button>
        {state.kind === "chapters_failed" && rigUuid !== null && (
          <FindSourcesButton
            label={copy.tryChapters}
            rig={rigUuid}
            isPrivate={stages.some(({ id }) => id === "notes")}
            disabled={retry.isPending}
            args={{ tracks: [...state.chapters] }}
            start={(args) =>
              retry.mutate(
                { op: "research", rig: rigUuid, args },
                { onSuccess: ({ id }) => void navigate(paths.activityTask(id)) },
              )
            }
          />
        )}
      </div>
      {children.length > 0 && list}
      {sections}
    </>
  );
}
