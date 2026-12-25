import {
  type Job,
  type JobLogEvent,
  parseWorkScope,
  type RigDetail,
  type SourceVia,
} from "@learn-rig/contract";
import { Skeleton, StepList, type StepListItem, type StepState, Text } from "@learn-rig/ui";
import { type ReactNode, useMemo } from "react";
import { Link } from "react-router";
import { progressCopy as copy, failureText, gateCounts, moreIssues } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { scopeLabel } from "../build/now-line.js";
import { taskFailure } from "../plan/failure.js";
import { ErrorView } from "../shell/error-view.js";
import { DecisionBar, FilesOnDemand } from "./changes-view.js";
import { opLabel } from "./describe.js";
import { useJobLog } from "./job-log.js";
import { summarizeProgress, type TaskProgress } from "./progress.js";
import { sourceName } from "./refresh-preview.js";
import { between, timeText } from "./times.js";

const MAX_LINES = 12;
export const LINK = "text-accent underline underline-offset-4";

const STATES: Readonly<Record<TaskProgress["state"], StepState>> = {
  running: "current",
  succeeded: "done",
  failed: "failed",
  cancelled: "stopped",
  skipped: "skipped",
};

/** A scope that isn't about one topic says nothing to a learner; what is being done does. */
function stepLabel({ scope }: TaskProgress, op: string, course: RigDetail | undefined): string {
  if (/^(?:rig$|job:|scenario:)/.test(scope)) return opLabel(op);
  // Some tasks are about a whole topic and not about one of its lessons.
  const topic = /^node:([^/]+)$/.exec(scope)?.[1];
  const title =
    course?.availability === "available"
      ? course.curriculum.tracks.flatMap(({ nodes }) => nodes).find(({ id }) => id === topic)?.title
      : undefined;
  return title ?? scopeLabel(scope, course);
}

function addressText(url: string): string {
  try {
    const { host, pathname } = new URL(url);
    return `${host}${pathname === "/" ? "" : pathname}`;
  } catch {
    return url;
  }
}

/** The agent chose these addresses, so they are text and not links. */
function Lines({ title, items }: { title: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      <Text size="sm" className="font-semibold">
        {title}
      </Text>
      <ul className="list-disc space-y-1 pl-5 text-sm text-fg-muted">
        {items.slice(0, MAX_LINES).map((item) => (
          <li key={item} className="wrap-anywhere">
            {item}
          </li>
        ))}
      </ul>
      {items.length > MAX_LINES && <Text size="sm">{moreIssues(items.length - MAX_LINES)}</Text>}
    </div>
  );
}

function StepTechnical({ task }: { task: TaskProgress }) {
  const { error, lastGate: gate, commit } = task;
  if (!error && !gate && !commit) return null;
  return (
    <details className="text-sm text-fg-muted">
      <summary className="min-h-11 cursor-pointer content-center">{copy.stepDetails}</summary>
      <div className="space-y-1 wrap-anywhere">
        {error && (
          <p>
            {copy.problemCode}: <code>{error.code}</code> · {error.message}
          </p>
        )}
        {gate && (
          <p>
            {gate.ok ? copy.checksPassed : copy.checksFailed} ·{" "}
            {gateCounts(gate.errors, gate.warnings)}
          </p>
        )}
        {gate && gate.diagnostics.length > 0 && (
          <ul className="list-disc pl-5">
            {gate.diagnostics.map(({ code, file, field, line, message }) => (
              <li key={JSON.stringify([file, field, line, code, message])}>
                <code>{code}</code> · {file}
                {line === undefined ? "" : `:${line}`} · {message}
              </li>
            ))}
          </ul>
        )}
        {gate && gate.hiddenDiagnostics > 0 && <p>{moreIssues(gate.hiddenDiagnostics)}</p>}
        {commit && (
          <p>
            {copy.commit} <code>{commit.sha.slice(0, 7)}</code>
          </p>
        )}
      </div>
    </details>
  );
}

/** Why a step failed. A refused change of the plan has a text of its own for each check. */
export function taskProblem({ error, lastGate }: TaskProgress): string {
  const refused = taskFailure(lastGate?.diagnostics.map(({ code }) => code) ?? []);
  return refused.known ? refused.text : (failureText(error?.code) ?? copy.someFailure);
}

function StepBody({ task, lesson }: { task: TaskProgress; lesson: string | undefined }) {
  const sources = [...new Set(task.sources.map((via: SourceVia) => sourceName(via)))];
  return (
    <>
      {task.state === "failed" && <Text>{taskProblem(task)}</Text>}
      {lesson && (
        <Link className={`inline-flex min-h-11 items-center ${LINK}`} to={lesson}>
          {copy.openLesson}
        </Link>
      )}
      <Lines title={copy.sourcesUsed} items={sources} />
      <Lines title={copy.pagesOpened} items={task.opened.map(addressText)} />
      <Lines title={copy.pagesRefused} items={task.refused.map(addressText)} />
      <StepTechnical task={task} />
    </>
  );
}

/** The lesson a finished step wrote, as long as it wasn't undone. */
function lessonOf(task: TaskProgress, job: Job): string | undefined {
  const { node, level } = parseWorkScope(task.scope);
  if (job.rigUuid === null || node === undefined || level === undefined) return undefined;
  if (job.decision === "reverted" || task.state !== "succeeded" || !task.commit) return undefined;
  return paths.lesson(job.rigUuid, node, level);
}

export function taskSteps(
  job: Job,
  events: readonly JobLogEvent[],
  course: RigDetail | undefined,
  live: boolean,
): StepListItem[] {
  const { tasks } = summarizeProgress(events);
  return tasks.map((task) => {
    const detail = [
      ...timeText(between(task.startedAt, task.endedAt)),
      ...(task.attempt > 1 ? [copy.tries(task.attempt)] : []),
    ];
    const lesson = lessonOf(task, job);
    const hasBody =
      task.state === "failed" ||
      lesson !== undefined ||
      task.lastGate !== undefined ||
      task.commit !== undefined ||
      task.error !== undefined ||
      task.sources.length + task.opened.length + task.refused.length > 0;
    return {
      id: task.taskId,
      label: stepLabel(task, job.op, course),
      // A log that was cut off still has the step as running.
      state: task.state === "running" && !live ? "stopped" : STATES[task.state],
      detail: detail.length > 0 && detail.join(" · "),
      body: hasBody && <StepBody task={task} lesson={lesson} />,
      open: tasks.length === 1 && task.state !== "running" ? true : undefined,
    };
  });
}

const stageUndo = {
  keep: copy.keepStage,
  undo: copy.undoStage,
};

/** What a job inside another one did. Its log is read when this is first shown. */
export function StageBody({
  job,
  events,
  course,
  busy,
  undo,
  children,
}: {
  job: Job;
  /** The log as the page already follows it. */
  events: readonly JobLogEvent[] | undefined;
  course: RigDetail | undefined;
  /** The task around it still runs, so nothing can be undone yet. */
  busy: boolean;
  undo: Pick<Parameters<typeof DecisionBar>[0]["text"], "title" | "body" | "confirm">;
  children?: ReactNode;
}) {
  const live = job.status === "running" || job.status === "queued";
  const log = useJobLog(job.id, events === undefined && !live);
  const known = events ?? log.data;
  const steps = useMemo(
    () => (known ? taskSteps(job, known, course, live) : []),
    [job, known, course, live],
  );
  return (
    <>
      {log.isError && known === undefined ? (
        <div className="space-y-2">
          <Text>{copy.logFailed}</Text>
          <ErrorView error={log.error} retry={() => void log.refetch()} />
        </div>
      ) : known === undefined && !live ? (
        <Skeleton className="h-12" aria-label={copy.loadingStep} />
      ) : steps.length > 0 ? (
        <StepList label={copy.steps} steps={steps} />
      ) : (
        <Text size="sm" tone="muted">
          {live ? copy.noSteps : copy.nothingRecorded}
        </Text>
      )}
      {children}
      {job.commits.length > 0 && <FilesOnDemand job={job} />}
      {!busy && !live && job.commits.length > 0 && job.decision !== null && (
        <DecisionBar job={job} text={{ ...stageUndo, ...undo }} />
      )}
    </>
  );
}
