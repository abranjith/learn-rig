import type { Job, PlanResponse } from "@learn-rig/contract";
import { Button, Text } from "@learn-rig/ui";
import { useState } from "react";
import { Link } from "react-router";
import { useCourseBuild } from "../../api/queries.js";
import { planCopy as copy } from "../../copy/plan.js";
import * as paths from "../../routes/paths.js";
import { BuildPanel } from "../build/build-panel.js";
import { AddPageDialog } from "./add-page-dialog.js";
import { ApproveBar } from "./approve-bar.js";
import { AskForChangesDialog } from "./ask-for-changes-dialog.js";
import { Attention } from "./attention.js";
import { BuildOrder } from "./build-order.js";
import { ChapterList } from "./chapter-list.js";
import { type PlanEditing, PlanEditingContext } from "./editing.js";
import { LeftOut } from "./left-out.js";
import { PendingChanges } from "./pending-changes.js";
import { GitConsent, PlanHeader } from "./plan-header.js";
import { PlanStatus } from "./plan-status.js";
import { Sites } from "./sites.js";
import { planState } from "./state.js";
import { usePlanTask } from "./use-plan-task.js";

/** Every section of a plan, and what the learner can do with it. Knows nothing of the route. */
export function PlanContent({
  response,
  job,
  onTask,
}: {
  response: PlanResponse;
  /** The task that changes this plan, if one was started. */
  job: Job | undefined;
  /** Follows another task, or none. */
  onTask: (id: string | undefined) => void;
}) {
  const { rig, plan, build, needsGitConsent } = response;
  const [agreed, setAgreed] = useState(false);
  const [asked, setAsked] = useState<{ question: string }>();
  const [pageFor, setPageFor] = useState<{ id: string; title: string }>();
  const { args } = useCourseBuild(rig.uuid);
  const gitInit = needsGitConsent && agreed;
  const task = usePlanTask({ response, job, gitInit, onStarted: onTask });
  const state = planState(response);
  const disabled = task.working || state === "building" || (needsGitConsent && !agreed);
  const editing: PlanEditing = { disabled, edit: task.edit, askForPage: setPageFor };

  return (
    <PlanEditingContext value={editing}>
      <div className="space-y-6">
        <PlanHeader response={response} state={state} />
        {needsGitConsent && <GitConsent agreed={agreed} onChange={setAgreed} />}
        <PlanStatus task={task} plan={plan} />
        {build && <BuildPanel course={rig.uuid} build={build} onPlanPage />}
        {state === "complete" && build?.state === "finished" && (
          <div className="flex flex-wrap items-center gap-3">
            <Text role="status">{copy.courseReady}</Text>
            <Button asChild>
              <Link to={paths.course(rig.uuid)}>{copy.openCourse}</Link>
            </Button>
          </div>
        )}
        <PendingChanges
          response={response}
          approve={
            state === "changes"
              ? { disabled, start: () => task.start({ op: "approve", args: {} }) }
              : undefined
          }
        />
        <Attention
          plan={plan}
          findSources={{ disabled, start: () => task.start({ op: "research", args: {} }) }}
          answer={{ disabled, start: (question) => setAsked({ question }) }}
        />
        <ChapterList plan={plan} />
        <LeftOut items={plan.leftOut} />
        <Sites plan={plan} />
        <BuildOrder plan={plan} />
        <ApproveBar
          response={response}
          state={state}
          disabled={disabled}
          gitInit={gitInit}
          limit={args.maxTotalUsd}
          onStarted={() => task.follow(undefined)}
        >
          <AskForChangesDialog
            rig={rig.uuid}
            disabled={disabled}
            gitInit={gitInit}
            asked={asked}
            onStarted={task.follow}
          />
        </ApproveBar>
      </div>
      {pageFor && (
        <AddPageDialog
          topic={pageFor}
          onClose={() => setPageFor(undefined)}
          onAdd={(url) => {
            setPageFor(undefined);
            task.edit({ type: "add-page", topic: pageFor.id, url });
          }}
        />
      )}
    </PlanEditingContext>
  );
}
