import type { Job, JobLogEvent, RigDetail } from "@learn-rig/contract";
import { StepList, type StepListItem, type StepState } from "@learn-rig/ui";
import { jobPending, useChildJobs } from "../../api/queries.js";
import { activityCopy, buildCopy, progressCopy } from "../../copy/index.js";
import { DecisionBar } from "./changes-view.js";
import { opLabel } from "./describe.js";
import { StageBody } from "./steps.js";
import type { useJobStream } from "./stream.js";
import { jobTime, timeText } from "./times.js";

type Stream = ReturnType<typeof useJobStream>;

const undoText = {
  build: {
    keep: buildCopy.keepEverything,
    undo: buildCopy.undoBuild,
    title: buildCopy.undoTitle,
    body: buildCopy.undoBody,
    confirm: buildCopy.undoBuild,
  },
  revise: {
    keep: buildCopy.keepEverything,
    undo: activityCopy.undo,
    title: activityCopy.undoTheseChanges,
    body: activityCopy.undoAll,
    confirm: activityCopy.confirmUndo,
  },
};
const canUndoAll = (op: string): op is keyof typeof undoText => Object.hasOwn(undoText, op);

/** Undoing one stage says so, whatever the task around it is. */
export const undoStageText = {
  title: progressCopy.undoStageTitle,
  body: activityCopy.undoAll,
  confirm: progressCopy.undoStage,
};

const STATES: Readonly<Record<Job["status"], StepState>> = {
  queued: "waiting",
  running: "current",
  succeeded: "done",
  failed: "attention",
  cancelled: "stopped",
  interrupted: "stopped",
};

/** A job inside another one can't still run once that one has ended. */
export const stageState = ({ status }: Job, live: boolean): StepState =>
  jobPending(status) && !live ? "stopped" : STATES[status];

/** The jobs inside a task, oldest first. The stream can be ahead of the list. */
export function useStageJobs(job: Job, stream: Pick<Stream, "child">, enabled: boolean) {
  const live = jobPending(job.status);
  const listed = useChildJobs(job.id, { enabled, live }).data ?? [];
  const child = stream.child?.job;
  return child && !listed.some(({ id }) => id === child.id) ? [...listed, child] : listed;
}

/** The log the page already follows; a stage that has ended is read when it opens. */
export function followedLog(stage: Job, stream: Pick<Stream, "child">) {
  return stream.child?.job.id === stage.id ? stream.child.events : undefined;
}

export function stageDetail(stage: Job, now: number): string | undefined {
  const { progress } = stage;
  const parts = [
    ...(progress && progress.tasksPlanned > 1
      ? [progressCopy.done(progress.tasksEnded, progress.tasksPlanned)]
      : []),
    ...timeText(jobTime(stage, now)),
  ];
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

type PlannedPart = Extract<JobLogEvent, { type: "build_plan" }>["parts"][number];

function stageTitle(
  { op, args }: Job,
  course: RigDetail | undefined,
  planned: readonly PlannedPart[],
) {
  const phase =
    course?.availability === "available"
      ? course.phases.find(({ id }) => id === args.phase)
      : undefined;
  return phase?.title ?? planned.find(({ id }) => id === args.phase)?.title ?? opLabel(op);
}

/** The stages of a build or an update: each opens to show its lessons, files and Undo. */
export function Stages({
  job,
  jobs,
  stream,
  course,
  now,
  step,
  onStep,
}: {
  job: Job;
  jobs: readonly Job[];
  stream: Stream;
  course: RigDetail | undefined;
  now: number;
  /** The stage the address asks for. */
  step: string | undefined;
  onStep: (id: string, open: boolean) => void;
}) {
  const live = jobPending(job.status);
  // Approving the plan writes nothing, so it's only worth a line when it went wrong.
  const shown = jobs.filter(({ op, status }) => op !== "approve" || status === "failed");
  const planned = stream.events.findLast((event) => event.type === "build_plan")?.parts ?? [];
  const started = new Set(jobs.map(({ args }) => args.phase));
  const next = live
    ? planned.filter(
        ({ id, state }) => !started.has(id) && state !== "done" && state !== "unsupported",
      )
    : [];
  const steps: StepListItem[] = [
    ...shown.map((stage) => {
      const state = stageState(stage, live);
      return {
        id: stage.id,
        label: stageTitle(stage, course, planned),
        state,
        detail: stageDetail(stage, now),
        open: stage.id === step || state === "current",
        body: (
          <StageBody
            job={stage}
            events={followedLog(stage, stream)}
            course={course}
            busy={live}
            undo={undoStageText}
          />
        ),
      };
    }),
    ...next.map(({ id, title }) => ({ id, label: title, state: "waiting" as const })),
  ];
  return (
    <>
      {steps.length > 0 && <StepList label={buildCopy.parts} steps={steps} onOpenChange={onStep} />}
      {canUndoAll(job.op) && jobs.length > 0 && job.commits.length === 0 && job.decision && (
        <DecisionBar job={job} text={undoText[job.op]} />
      )}
    </>
  );
}
