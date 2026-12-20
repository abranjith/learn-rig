import { type Job, ulidSchema } from "@learn-rig/contract";
import { Badge, Button, Heading, JobStatus, Skeleton, TaskProgressList, Text } from "@learn-rig/ui";
import { useMemo } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { jobPending, useCancelJob, useJob } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import {
  commandHint,
  gateCounts,
  moreIssues,
  partLabel,
  taskTitle,
  unknownCode,
} from "../../copy/index.js";
import * as paths from "../../routes/paths.js";

import { ErrorView } from "../shell/error-view.js";
import { SessionExpired } from "../shell/session-expired.js";
import { ChangesView } from "./changes-view.js";
import { cliCommand, exitMeaning, opLabel } from "./describe.js";
import { JobOutput, useJobOutput } from "./job-output.js";
import { summarizeProgress, type TaskProgress } from "./progress.js";
import { useJobStream } from "./stream.js";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function TaskDetail({ task }: { task: TaskProgress }) {
  const gate = task.lastGate;
  return (
    <div className="space-y-1">
      {task.error && (
        <p>
          {task.error.code} · {task.error.message}
        </p>
      )}
      {gate && (
        <>
          <p>
            {gate.ok ? activityCopy.gatePassed : activityCopy.gateFailed} ·{" "}
            {gateCounts(gate.errors, gate.warnings)}
          </p>
          {gate.diagnostics.length > 0 && (
            <ul className="list-disc pl-5">
              {gate.diagnostics.map(({ code, file, field, line, message }) => (
                <li key={JSON.stringify([file, field, line, code, message])}>
                  <code>{code}</code> · {file}
                  {line === undefined ? "" : `:${line}`} · {message}
                </li>
              ))}
            </ul>
          )}
          {gate.hiddenDiagnostics > 0 && <p>{moreIssues(gate.hiddenDiagnostics)}</p>}
        </>
      )}
    </div>
  );
}

function JobPage({ job }: { job: Job }) {
  const cancel = useCancelJob();
  const output = useJobOutput();
  const stream = useJobStream(job.id, output);
  const summary = useMemo(() => summarizeProgress(stream.events), [stream.events]);
  const logStart = stream.events.find((event) => event.type === "job_start");
  const recorded = summary.job;
  const progress = stream.events.length > 0 ? recorded : job.progress;
  const command = cliCommand(job.rigId ?? job.rigUuid ?? "<rig>", job.op, job.args);
  const args = job.args.flags;
  const dryRun =
    (typeof args === "object" && args !== null && "dryRun" in args && args.dryRun === true) ||
    job.args.dryRun === true ||
    logStart?.args.dryRun === true;
  const rigName = job.rigId ?? job.rigUuid;
  const reverts = job.op === "revert" ? ulidSchema.safeParse(job.args.job).data : undefined;
  const graded =
    job.op === "grade" &&
    job.rigUuid &&
    typeof job.args.scenario === "string" &&
    typeof job.args.submission === "number"
      ? { rig: job.rigUuid, scenario: job.args.scenario, submission: job.args.submission }
      : undefined;
  if (stream.lastError instanceof ApiError && stream.lastError.status === 401)
    return <SessionExpired />;
  return (
    <div className="min-w-0 space-y-6">
      <header className="space-y-3">
        <Heading level={1}>{taskTitle(opLabel(job.op))}</Heading>
        {dryRun && <Badge>{activityCopy.preview}</Badge>}
        <JobStatus
          op={
            job.rigUuid ? (
              <Link className="text-accent underline" to={paths.course(job.rigUuid)}>
                {rigName}
              </Link>
            ) : (
              (rigName ?? activityCopy.taskStatus)
            )
          }
          status={job.status}
          decision={job.decision ?? undefined}
          labels={{
            decision: {
              pending: activityCopy.pending,
              kept: activityCopy.kept,
              reverted: activityCopy.undone,
            },
          }}
          startedAt={job.startedAt ?? undefined}
          endedAt={job.endedAt ?? undefined}
          progress={progress && { done: progress.tasksEnded, total: progress.tasksStarted }}
          actions={
            jobPending(job.status) && (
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
        <Text className="text-fg-muted">
          {job.origin === "shell" ? activityCopy.startedHere : activityCopy.startedFromCli} ·{" "}
          {usd.format(progress?.costUsd ?? 0)}
        </Text>
        {graded && (
          <Text>
            {activityCopy.checkedFor} {graded.scenario} (
            <Link
              className="text-accent underline"
              to={paths.challenge(graded.rig, graded.scenario, graded.submission)}
            >
              {activityCopy.openAttempt}
            </Link>
            )
          </Text>
        )}
        {reverts && (
          <Text>
            {activityCopy.undoesTask}{" "}
            <Link className="text-accent underline" to={paths.activityTask(reverts)}>
              {reverts}
            </Link>
          </Text>
        )}
        {job.revertJobId && Math.max(job.commits.length, recorded.commits) === 0 && (
          <Text>
            {activityCopy.undoneByTask}{" "}
            <Link className="text-accent underline" to={paths.activityTask(job.revertJobId)}>
              {job.revertJobId}
            </Link>
          </Text>
        )}
        {cancel.error && <ErrorView error={cancel.error} />}
        {job.status === "failed" && (
          <div className="space-y-1">
            <Text>
              {activityCopy.exitCode} {job.exitCode ?? unknownCode}. {exitMeaning(job.exitCode)}
            </Text>
            <Text>
              {commandHint} <code className="break-words font-mono">{command}</code>.
            </Text>
          </div>
        )}
        {job.status === "interrupted" && <Text>{activityCopy.interrupted}</Text>}
      </header>

      <section className="space-y-2" aria-label={activityCopy.taskDetails}>
        <Heading level={2}>{activityCopy.output}</Heading>
        {stream.connection === "connecting" && (
          <Text size="sm" className="text-fg-muted">
            {activityCopy.connecting}
          </Text>
        )}
        {stream.lastError && <Text role="alert">{stream.lastError.message}</Text>}
        {stream.truncated && (
          <Text size="sm" className="text-fg-muted">
            {activityCopy.trimmed}
          </Text>
        )}
        {job.origin === "cli" ? (
          <Text>{activityCopy.cliOutput}</Text>
        ) : (
          <JobOutput
            {...{ output }}
            inputEnabled={job.status === "running" && stream.connection === "open"}
            onInput={stream.send}
            onResize={stream.resize}
          />
        )}
      </section>

      <section className="space-y-2" aria-label={activityCopy.progress}>
        <Heading level={2}>{activityCopy.progress}</Heading>
        {summary.tasks.length > 0 ? (
          <TaskProgressList
            tasks={summary.tasks.map((task) => ({
              ...task,
              id: task.taskId,
              label: partLabel(task.scope),
              commitShort: task.commit?.sha.slice(0, 7),
              detail: (task.error || task.lastGate) && <TaskDetail task={task} />,
            }))}
          />
        ) : (
          <Text size="sm" className="text-fg-muted">
            {activityCopy.noTasksRecordedYet}
          </Text>
        )}
      </section>
      {Math.max(job.commits.length, recorded.commits) > 0 && (
        <ChangesView job={job} commitCount={Math.max(job.commits.length, recorded.commits)} />
      )}
    </div>
  );
}

function LoadedJobView({ id }: { id: string }) {
  const query = useJob(id);
  if (query.error instanceof ApiError && query.error.status === 404)
    return <Heading level={1}>{activityCopy.taskNotFound}</Heading>;
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  if (!query.data) return <Skeleton className="h-40" aria-label={activityCopy.loadingTask} />;
  return <JobPage key={id} job={query.data} />;
}

export function JobView() {
  const { id } = useParams();
  const valid = ulidSchema.safeParse(id);
  if (!valid.success) return <Heading level={1}>{activityCopy.taskNotFound}</Heading>;
  return <LoadedJobView id={valid.data} />;
}
