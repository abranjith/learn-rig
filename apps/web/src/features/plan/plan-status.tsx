import type { CoursePlan, Job } from "@learn-rig/contract";
import { Button, Text } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { jobPending } from "../../api/queries.js";
import { planCopy as copy } from "../../copy/plan.js";
import { requestCopy } from "../../copy/requests.js";
import { updateCopy } from "../../copy/update.js";
import * as paths from "../../routes/paths.js";
import { useJobStream } from "../jobs/stream.js";
import { codesIn, refusedCodes, taskFailure } from "./failure.js";
import type { PlanOp } from "./state.js";
import type { PlanTask } from "./use-plan-task.js";

const { status } = copy;

const answersPage = (edit: { type?: string; target?: { type?: string } } | undefined) =>
  edit?.type === "answer-request" && edit.target?.type === "page";

const addsPage = ({ args }: Pick<Job, "args">) =>
  Array.isArray(args.edits) &&
  args.edits.some(
    (edit) => edit?.type === "add-page" || (answersPage(edit) && edit.answer === "allow"),
  );

const discards = ({ args }: Pick<Job, "args">) =>
  Array.isArray(args.edits) && args.edits.some((edit) => edit?.type === "discard-update");

/** Whether the plan is approved, and what in it or in its changes still needs attention. */
export type PlanFacts = Pick<CoursePlan, "status"> & { readonly attention: readonly unknown[] };

/** What to say about a task that runs, has worked or has failed. */
export function taskText(
  job: Pick<Job, "op" | "status" | "args"> & Partial<Pick<Job, "decision">>,
  plan: PlanFacts,
): string {
  const op = job.op as PlanOp;
  if (jobPending(job.status)) {
    return {
      "plan-edit": addsPage(job) ? status.openingPage : status.saving,
      revert: status.undoing,
      revise: plan.status === "approved" ? updateCopy.preparing : status.updating,
      approve: status.approving,
      research: status.finding,
    }[op];
  }
  if (job.status === "succeeded") {
    return {
      "plan-edit": discards(job) ? updateCopy.discarded : status.saved,
      revert: status.undone,
      revise: plan.status === "approved" ? status.changesReady : status.updated,
      approve: status.approved,
      research: plan.attention.length > 0 ? status.foundSome : status.found,
    }[op];
  }
  // A part of the work was saved, such as the changes without all of their sources.
  const partly = plan.status === "approved" && typeof job.decision === "string";
  return {
    "plan-edit": copy.failure.other,
    revert: status.undoRefused,
    revise: partly ? status.partlyReady : status.updateFailed,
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
  const page = Array.isArray(job.args.edits) && job.args.edits.some(answersPage);
  return (
    <>
      <Text>
        {page && codes.includes("plan.page.unreadable") ? requestCopy.pageUnreadable : text}
      </Text>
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
export function PlanStatus({ task, plan }: { task: PlanTask; plan: PlanFacts }) {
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
