import type { CoursePlan, Job } from "@learn-rig/contract";
import { Button, Text } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { jobPending } from "../../api/queries.js";
import { planCopy as copy } from "../../copy/plan.js";
import * as paths from "../../routes/paths.js";
import { useJobStream } from "../jobs/stream.js";
import { codesIn, refusedCodes, taskFailure } from "./failure.js";
import type { PlanOp } from "./state.js";
import type { PlanTask } from "./use-plan-task.js";

const { status } = copy;

const addsPage = ({ args }: Pick<Job, "args">) =>
  Array.isArray(args.edits) && args.edits.some((edit) => edit?.type === "add-page");

/** What to say about a task that runs, has worked or has failed. */
export function taskText(
  job: Pick<Job, "op" | "status" | "args">,
  plan: Pick<CoursePlan, "status" | "attention">,
): string {
  const op = job.op as PlanOp;
  if (jobPending(job.status)) {
    return {
      "plan-edit": addsPage(job) ? status.openingPage : status.saving,
      revert: status.undoing,
      revise: status.updating,
      approve: status.approving,
      research: status.finding,
    }[op];
  }
  if (job.status === "succeeded") {
    return {
      "plan-edit": status.saved,
      revert: status.undone,
      revise: plan.status === "approved" ? status.changesReady : status.updated,
      approve: status.approved,
      research: plan.attention.length > 0 ? status.foundSome : status.found,
    }[op];
  }
  return {
    "plan-edit": copy.failure.other,
    revert: status.undoRefused,
    revise: status.updateFailed,
    approve: status.approveFailed,
    research: status.findFailed,
  }[op];
}

const none = () => {};
/** Reads why a change wasn't saved from the task's own events. */
function EditFailure({ job, openTask }: { job: Job; openTask: ReactNode }) {
  const { events, connection } = useJobStream(job.id, { onOutput: none, onReset: none });
  const codes = codesIn(events);
  if (codes.length === 0 && connection !== "closed" && connection !== "failed") return null;
  const { text, known } = taskFailure(codes);
  return (
    <>
      <Text>{text}</Text>
      {!known && openTask}
    </>
  );
}

function refusedText(error: Error, undoing: boolean): string {
  const codes = refusedCodes(error);
  if (codes) return taskFailure(codes).text;
  if (undoing && error instanceof ApiError && error.code === "not_pending")
    return status.undoRefused;
  return describeApiError(error);
}

/** How the learner's last change is going. Always on the page, so each new text is announced. */
export function PlanStatus({ task, plan }: { task: PlanTask; plan: CoursePlan }) {
  const { job, working, error } = task;
  const pending = job && jobPending(job.status);
  const openTask = job && (
    <Button asChild variant="ghost">
      <Link to={paths.activityTask(job.id)}>{copy.openTask}</Link>
    </Button>
  );
  const failed = job && !pending && job.status !== "succeeded";
  let content: ReactNode;
  if (error) content = <Text>{refusedText(error, task.undoError)}</Text>;
  // The result is told once the page shows it.
  else if (!job || (working && !pending)) content = null;
  else if (failed && job.op === "plan-edit")
    content = <EditFailure key={job.id} job={job} openTask={openTask} />;
  else
    content = (
      <>
        <Text>{taskText(job, plan)}</Text>
        {(failed || (pending && job.op !== "plan-edit" && job.op !== "revert")) && openTask}
      </>
    );
  const canUndo = job && !error && !working && job.op !== "revert" && job.decision === "pending";
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 empty:hidden">
      {content}
      {content && canUndo && (
        <Button variant="outline" onClick={() => task.undo(job.id)}>
          {copy.undo}
        </Button>
      )}
    </div>
  );
}
