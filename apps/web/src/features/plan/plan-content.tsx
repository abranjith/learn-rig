import type { Job, PlanResponse, ResearchRequest } from "@learn-rig/contract";
import { AppendixSection, Button, Text } from "@learn-rig/ui";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { jobPending, useCourseBuild } from "../../api/queries.js";
import { planCopy as copy } from "../../copy/plan.js";
import { updateCopy } from "../../copy/update.js";
import * as paths from "../../routes/paths.js";
import { BuildPanel } from "../build/build-panel.js";
import { useShowToast } from "../shell/toast-provider.js";
import { AddPageDialog } from "./add-page-dialog.js";
import { ApproveBar } from "./approve-bar.js";
import { AskForChangesDialog } from "./ask-for-changes-dialog.js";
import { Attention } from "./attention.js";
import { BuildOrder } from "./build-order.js";
import { ChapterList } from "./chapter-list.js";
import { type PlanEditing, PlanEditingContext } from "./editing.js";
import { SECTION } from "./edits.js";
import type { FindSources } from "./find-sources.js";
import { LeftOut } from "./left-out.js";
import { PendingSites } from "./pending-changes.js";
import { GitConsent, PlanHeader } from "./plan-header.js";
import { PlanStatus } from "./plan-status.js";
import { SiteRequests, useAnswerToast } from "./site-requests.js";
import { Sites } from "./sites.js";
import { planState } from "./state.js";
import { DiscardChanges, UpdateView } from "./update-view.js";
import { type PlanTask, usePlanTask } from "./use-plan-task.js";

/** Leads the learner to their changes once the task that prepared them has ended. */
function useReadyChanges({ job, working }: PlanTask, { plan, update }: PlanResponse) {
  const showToast = useShowToast();
  /** The task this page saw running, so a reload doesn't move the focus again. */
  const seen = useRef<string>(undefined);
  useEffect(() => {
    if (job && jobPending(job.status)) seen.current = job.id;
    if (!job || working || seen.current !== job.id) return;
    seen.current = undefined;
    const prepares = job.op === "revise" || job.op === "research";
    const saved = job.status === "succeeded" || job.decision !== null;
    if (!prepares || !saved || update === null || plan.status !== "approved") return;
    document.getElementById(SECTION.changes)?.focus();
    showToast({ message: updateCopy.ready });
  }, [job, working, plan.status, update, showToast]);
}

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
  const { rig, plan, build, needsGitConsent, update, openWeb } = response;
  const [agreed, setAgreed] = useState(false);
  const [asked, setAsked] = useState<{ question: string }>();
  const [pageFor, setPageFor] = useState<{ id: string; title: string }>();
  const { args } = useCourseBuild(rig.uuid);
  const gitInit = needsGitConsent && agreed;
  const task = usePlanTask({ response, job, gitInit, onStarted: onTask });
  const state = planState(response);
  const disabled = task.working || state === "building" || (needsGitConsent && !agreed);
  useReadyChanges(task, response);
  useAnswerToast(task);
  const findSources = (args: ResearchRequest): FindSources => ({
    rig: rig.uuid,
    isPrivate: openWeb.private,
    disabled,
    args,
    start: (request) => task.start({ op: "research", args: request }),
  });
  const approve = { disabled, start: () => task.start({ op: "approve", args: {} }) };
  const editing: PlanEditing = { disabled, edit: task.edit, askForPage: setPageFor };

  const current = (
    <>
      <Attention
        plan={plan}
        findSources={findSources({})}
        answer={{ disabled, start: (question) => setAsked({ question }) }}
      />
      {update === null && <SiteRequests response={response} level={2} />}
      <ChapterList plan={plan} />
      <LeftOut items={plan.leftOut} />
      <Sites plan={plan} />
      <BuildOrder plan={plan} />
    </>
  );
  const actions = (
    <ApproveBar
      response={response}
      state={state}
      // A build writes the parts of the plan in turn, so another one can't start while it waits.
      disabled={disabled || (update !== null && state === "waiting")}
      busy={task.working}
      gitInit={gitInit}
      limit={args.maxTotalUsd}
      onStarted={() => task.follow(undefined)}
    >
      {update !== null && update.problems.length === 0 && (
        <Button
          variant="outline"
          disabled={
            approve.disabled ||
            state === "waiting" ||
            update.attention.some(({ kind }) => kind === "no-source")
          }
          onClick={approve.start}
        >
          {updateCopy.approveOnly}
        </Button>
      )}
      <AskForChangesDialog
        rig={rig.uuid}
        disabled={disabled}
        gitInit={gitInit}
        privateDraft={plan.status !== "approved" && openWeb.private}
        update={plan.status === "approved" ? openWeb : undefined}
        asked={asked}
        onStarted={task.follow}
      />
      {update !== null && (
        <DiscardChanges disabled={disabled} start={() => task.edit({ type: "discard-update" })} />
      )}
    </ApproveBar>
  );

  return (
    <PlanEditingContext value={editing}>
      <div className="space-y-6">
        <PlanHeader response={response} state={state} />
        {needsGitConsent && <GitConsent agreed={agreed} onChange={setAgreed} />}
        <PlanStatus
          task={task}
          plan={{ status: plan.status, attention: (update ?? plan).attention }}
        />
        {build && <BuildPanel course={rig.uuid} build={build} onPlanPage />}
        {state === "complete" && build?.state === "finished" && (
          <div className="flex flex-wrap items-center gap-3">
            <Text role="status">{copy.courseReady}</Text>
            <Button asChild>
              <Link to={paths.course(rig.uuid)}>{copy.openCourse}</Link>
            </Button>
          </div>
        )}
        <PendingSites response={response} approve={state === "changes" ? approve : undefined} />
        {update === null ? (
          <>
            {current}
            {actions}
          </>
        ) : (
          <>
            <UpdateView
              update={update}
              plan={plan}
              findSources={findSources({ pending: true })}
              requests={<SiteRequests response={response} level={3} />}
            />
            {actions}
            <AppendixSection
              icon="list"
              tone="neutral"
              title={updateCopy.currentCourse}
              hint={copy.size(
                plan.size.chapters,
                plan.size.topics,
                plan.size.parts,
                plan.size.lessons,
              )}
            >
              <div className="space-y-6">{current}</div>
            </AppendixSection>
          </>
        )}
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
