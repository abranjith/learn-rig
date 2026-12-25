import {
  initialWorkState,
  type Job,
  type JobLogEvent,
  reduceWork,
  ulidSchema,
  workNow,
} from "@learn-rig/contract";
import { Badge, Button, Heading, JobStatus, Skeleton, StepList, Text } from "@learn-rig/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useMemo, useRef } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { jobPending, rigQuery, useCancelJob, useJob } from "../../api/queries.js";
import { activityCopy, buildCopy, progressCopy as copy, failureText } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { BuildPanel } from "../build/build-panel.js";
import { hasBuildPanel } from "../build/describe.js";
import { NowLine, nowFromWork, scopeNames } from "../build/now-line.js";
import { CreationPage } from "../create-course/creation-view.js";
import { SiteRequestsLink } from "../plan/site-requests.js";
import { ErrorView } from "../shell/error-view.js";
import { SessionExpired } from "../shell/session-expired.js";
import { ChangesView } from "./changes-view.js";
import { exitMeaning, opLabel } from "./describe.js";
import { useJobOutput } from "./job-output.js";
import { useOpenStep } from "./open-step.js";
import { BackLink, HowItRuns, Technical } from "./page-sections.js";
import { summarizeProgress } from "./progress.js";
import { isStaleRefresh, RefreshPreview } from "./refresh-preview.js";
import { Stages, useStageJobs } from "./stages.js";
import { LINK, taskProblem, taskSteps } from "./steps.js";
import { useJobStream } from "./stream.js";
import { buildTimes, timesText, useNow } from "./times.js";

/** Tasks that do their work in jobs of their own. */
const WITH_STAGES = new Set(["build", "revise"]);

/** When a task that this page saw run ends, the title gets a focus that would else be lost. */
function useFocusAtEnd(ended: boolean, titleId: string) {
  const sawRunning = useRef(false);
  if (!ended) sawRunning.current = true;
  useEffect(() => {
    if (!ended || !sawRunning.current) return;
    sawRunning.current = false;
    // Someone who is reading a step stays there.
    if (document.activeElement === null || document.activeElement === document.body)
      document.getElementById(titleId)?.focus({ preventScroll: true });
  }, [ended, titleId]);
}

/** A link to another task, named by what that task did. */
function TaskLink({ id }: { id: string }) {
  const job = useJob(id).data;
  return (
    <Link className={LINK} to={paths.activityTask(id)}>
      {job ? opLabel(job.op) : activityCopy.openTask}
    </Link>
  );
}

function Related({ job, commits }: { job: Job; commits: number }) {
  const lines: ReactNode[] = [];
  const { scenario, submission } = job.args;
  if (
    job.op === "grade" &&
    job.rigUuid &&
    typeof scenario === "string" &&
    typeof submission === "number"
  )
    lines.push(
      <Text key="graded">
        {activityCopy.checkedFor} {scenario} (
        <Link className={LINK} to={paths.challenge(job.rigUuid, scenario, submission)}>
          {activityCopy.openAttempt}
        </Link>
        )
      </Text>,
    );
  const reverts = job.op === "revert" ? ulidSchema.safeParse(job.args.job).data : undefined;
  if (reverts)
    lines.push(
      <Text key="reverts">
        {activityCopy.undoes}: <TaskLink id={reverts} />
      </Text>,
    );
  // With changes of its own, the line on Undo says it.
  if (job.revertJobId && commits === 0 && !WITH_STAGES.has(job.op))
    lines.push(
      <Text key="undone">
        {activityCopy.undoneBy}: <TaskLink id={job.revertJobId} />
      </Text>,
    );
  if (job.build?.state === "finished")
    lines.push(<SiteRequestsLink key="requests" rig={job.build.rig} />);
  return lines;
}

/** Why a task failed, in one line. The steps and the technical details have the rest. */
function failureOf(job: Job, events: readonly JobLogEvent[]): string {
  const stopped = events.find((event) => event.type === "job_stopped");
  const problem = events.find((event) => event.type === "job_problem");
  const text = failureText(stopped?.code) ?? failureText(problem?.code);
  if (text) return text;
  const failed = summarizeProgress(events).tasks.filter(({ state }) => state === "failed");
  const [only] = failed;
  return failed.length === 1 && only?.error ? taskProblem(only) : exitMeaning(job.exitCode);
}

const isDryRun = (job: Job, events: readonly JobLogEvent[]) => {
  const { flags } = job.args;
  const start = events.find((event) => event.type === "job_start");
  return (
    (typeof flags === "object" && flags !== null && "dryRun" in flags && flags.dryRun === true) ||
    job.args.dryRun === true ||
    start?.args.dryRun === true
  );
};

function TaskPage({ job }: { job: Job }) {
  const cancel = useCancelJob();
  const output = useJobOutput();
  const stream = useJobStream(job.id, output);
  const { events, child } = stream;
  const course = useQuery({ ...rigQuery(job.rigUuid ?? ""), enabled: job.rigUuid !== null }).data;
  const live = jobPending(job.status);
  const now = useNow(live);
  const withStages = WITH_STAGES.has(job.op);
  const jobs = useStageJobs(job, stream, withStages);
  const { step, setStep } = useOpenStep();
  const titleId = useId();
  useFocusAtEnd(!live, titleId);
  // A new stage belongs in the list at once.
  const childState = child && `${child.job.id} ${child.job.status}`;
  const client = useQueryClient();
  useEffect(() => {
    if (childState) void client.invalidateQueries({ queryKey: ["jobs", "parent", job.id] });
  }, [client, childState, job.id]);

  const recorded = useMemo(() => summarizeProgress(events).job, [events]);
  const current = child?.events ?? events;
  const work = useMemo(() => workNow(current.reduce(reduceWork, initialWorkState)), [current]);
  const steps = useMemo(
    () => (withStages && jobs.length > 0 ? [] : taskSteps(job, events, course, live)),
    [withStages, jobs.length, job, events, course, live],
  );
  if (stream.lastError instanceof ApiError && stream.lastError.status === 401)
    return <SessionExpired />;

  const panel = hasBuildPanel(job.build) ? job.build : undefined;
  const progress = events.length > 0 ? recorded : job.progress;
  const commits = Math.max(job.commits.length, recorded.commits);
  const read = child ? [events, child.events] : [events];
  const failed = job.status === "failed" && !job.build && !isStaleRefresh(job, events);
  const how = (
    <HowItRuns
      job={job}
      logs={read}
      ended={jobs
        .filter(({ id, status }) => id !== child?.job.id && !jobPending(status))
        .map(({ id }) => id)}
    />
  );
  // The time from start to end says little about a build that waited.
  const timed = job.op !== "build" || jobs.length === 0;
  return (
    <>
      <header className="space-y-3">
        <BackLink job={job} course={course} />
        <Heading level={1} id={titleId} tabIndex={-1} className="outline-none">
          {opLabel(job.op)}
        </Heading>
        {isDryRun(job, events) && <Badge>{activityCopy.preview}</Badge>}
        {panel ? (
          <BuildPanel course={panel.rig} build={panel} />
        ) : (
          <JobStatus
            op={activityCopy.status}
            status={job.status}
            now={now}
            decision={job.decision ?? undefined}
            labels={{
              decision: {
                pending: activityCopy.pending,
                kept: activityCopy.kept,
                reverted: activityCopy.undone,
              },
              ...(job.build && { status: { [job.status]: buildCopy.state[job.build.state] } }),
            }}
            startedAt={(timed && job.startedAt) || undefined}
            endedAt={job.endedAt ?? undefined}
            progress={
              withStages
                ? undefined
                : progress && { done: progress.tasksEnded, total: progress.tasksPlanned }
            }
            actions={
              live && (
                <Button
                  variant="outline"
                  disabled={cancel.isPending}
                  onClick={() => cancel.mutate(job.id)}
                >
                  {activityCopy.stopTask}
                </Button>
              )
            }
          />
        )}
        {!timed && (
          <Text tone="muted" className="tabular-nums" data-testid="times">
            {timesText(buildTimes(job, jobs, events, now))}
          </Text>
        )}
        {live && !job.build && work && scopeNames(work.scope, course) && (
          <NowLine now={nowFromWork(work, course)} />
        )}
        {cancel.error && <ErrorView error={cancel.error} />}
        {failed && <Text>{failureOf(job, [...events, ...(child?.events ?? [])])}</Text>}
        {job.status === "interrupted" && <Text>{activityCopy.interrupted}</Text>}
        <Related job={job} commits={commits} />
      </header>

      {job.op === "refresh" && <RefreshPreview job={job} events={events} course={course} />}

      <section className="space-y-3" aria-labelledby={`${titleId}-steps`}>
        <Heading level={2} id={`${titleId}-steps`}>
          {withStages ? buildCopy.parts : copy.steps}
        </Heading>
        {withStages && <Stages {...{ job, jobs, stream, course, now, step }} onStep={setStep} />}
        {steps.length > 0 ? (
          <StepList label={copy.steps} steps={steps} />
        ) : (
          jobs.length === 0 && (
            <Text size="sm" tone="muted">
              {live ? copy.noSteps : copy.noStepsRecorded}
            </Text>
          )
        )}
      </section>

      <div className="space-y-3">
        {commits > 0 ? (
          <ChangesView job={job} commitCount={commits}>
            {how}
          </ChangesView>
        ) : (
          how
        )}
        <Technical {...{ job, stream, output }} />
      </div>
    </>
  );
}

/** A stage has no page of its own: its address opens the task around it, with that stage open. */
function StageRedirect({ job, parent }: { job: Job; parent: string }) {
  const query = useJob(parent);
  if (query.data) return <Navigate to={paths.activityTask(parent, job.id)} replace />;
  // Without the task around it, the stage is all there is to show.
  if (query.isError) return <TaskPage key={job.id} job={job} />;
  return <Skeleton className="h-40" aria-label={activityCopy.loadingTask} />;
}

function LoadedJobView({ id }: { id: string }) {
  const query = useJob(id);
  const job = query.data;
  if (query.error instanceof ApiError && query.error.status === 404)
    return <Heading level={1}>{activityCopy.taskNotFound}</Heading>;
  if (query.isError && !job)
    return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  if (!job) return <Skeleton className="h-40" aria-label={activityCopy.loadingTask} />;
  if (job.parentJobId !== null) return <StageRedirect job={job} parent={job.parentJobId} />;
  return job.op === "new" ? <CreationPage key={id} job={job} /> : <TaskPage key={id} job={job} />;
}

/** `/activity/:id`: the one page of a task, whatever it does. */
export function JobView() {
  const id = ulidSchema.safeParse(useParams().id).data;
  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl space-y-6">
      {id === undefined ? (
        <Heading level={1}>{activityCopy.taskNotFound}</Heading>
      ) : (
        <LoadedJobView key={id} id={id} />
      )}
    </div>
  );
}
