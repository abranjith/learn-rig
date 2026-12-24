import type { Job, JobRequest, PlanResponse } from "@learn-rig/contract";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  invalidateJobContent,
  jobPending,
  planKey,
  useRevertJob,
  useStartJob,
} from "../../api/queries.js";
import { focusAfter, focusAfterAnswer, type PlanEditIntent, toPlanEditArgs } from "./edits.js";
import { refusedCodes } from "./failure.js";
import { isPlanOp } from "./state.js";

type Request = Extract<JobRequest, { op: "plan-edit" | "research" | "approve" }>;
/** A task without its course and consent, which the hook adds. */
type Ask = Request extends infer R ? (R extends Request ? Pick<R, "op" | "args"> : never) : never;

export interface PlanTask {
  /** The task the page follows. */
  readonly job: Job | undefined;
  /** A task runs, or the page doesn't show its result yet. */
  readonly working: boolean;
  /** Why the last request started nothing. */
  readonly error: Error | null;
  /** True when `error` is about undoing. */
  readonly undoError: boolean;
  readonly edit: (intent: PlanEditIntent) => void;
  readonly start: (request: Ask) => void;
  readonly undo: (id: string) => void;
  /** Follows a task that something else on the page started, or none. */
  readonly follow: (id: string | undefined) => void;
}

/** Focuses the first of these elements that is on the page and can be used. */
function focusFirst(ids: readonly string[]) {
  for (const id of ids) {
    const found = document.getElementById(id);
    // A menu names itself after its button's own id, so the id is on the element around it.
    const element = found?.querySelector<HTMLElement>("[aria-haspopup=menu]") ?? found;
    if (element === null || element.matches(":disabled")) continue;
    element.focus();
    if (document.activeElement === element) return;
  }
}

/** Starts the tasks that change a plan, one at a time, and follows them to their end. */
export function usePlanTask({
  response,
  job: tracked,
  gitInit,
  onStarted,
}: {
  response: PlanResponse;
  job: Job | undefined;
  /** The learner has agreed to a Git folder. */
  gitInit: boolean;
  onStarted: (id: string | undefined) => void;
}): PlanTask {
  const client = useQueryClient();
  const start = useStartJob();
  const revert = useRevertJob();
  const [shown, setShown] = useState<string>();
  /** The last task started here: the page's address names it a moment later. */
  const [begun, setBegun] = useState<string>();
  /** A second click can come before the first one has disabled the button. */
  const asking = useRef(false);
  const focus = useRef<readonly string[]>([]);
  const { uuid } = response.rig;
  const job = tracked && tracked.rigUuid === uuid && isPlanOp(tracked.op) ? tracked : undefined;
  const ended = job && !jobPending(job.status) ? job.id : undefined;

  useEffect(() => {
    if (ended === undefined) return;
    let current = true;
    void client.invalidateQueries({ queryKey: ["jobs"] });
    void invalidateJobContent(client).finally(() =>
      // The new plan reaches the page through the same queue, so it is shown by then.
      notifyManager.schedule(() => {
        if (current) setShown(ended);
      }),
    );
    return () => {
      current = false;
    };
  }, [client, ended]);

  const working =
    start.isPending ||
    revert.isPending ||
    (begun !== undefined && tracked?.id !== begun) ||
    (job !== undefined && shown !== job.id);
  // A control that was used may be gone, or was disabled while its task ran.
  useEffect(() => {
    if (working || focus.current.length === 0) return;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (lost) focusFirst(focus.current);
    focus.current = [];
  }, [working]);

  function follow(id: string | undefined) {
    setBegun(id);
    onStarted(id);
  }
  function begin(request: Ask) {
    if (asking.current) return;
    asking.current = true;
    revert.reset();
    start.mutate(
      { ...request, rig: uuid, ...(gitInit ? { flags: { gitInit: true } } : {}) },
      {
        onSuccess: ({ id }) => follow(id),
        onError: (error) => {
          // The page that asked was out of date.
          if (refusedCodes(error)) void client.invalidateQueries({ queryKey: planKey(uuid) });
        },
        onSettled: () => {
          asking.current = false;
        },
      },
    );
  }
  return {
    job,
    working,
    error: start.error ?? revert.error,
    undoError: revert.error !== null,
    start: (request) => {
      focus.current = [];
      begin(request);
    },
    edit: (intent) => {
      focus.current =
        intent.type === "answer-request"
          ? focusAfterAnswer(intent.target, response.siteRequests)
          : focusAfter(intent, response.plan);
      begin({ op: "plan-edit", args: toPlanEditArgs(intent, response.plan) });
    },
    follow: (id) => {
      focus.current = [];
      start.reset();
      revert.reset();
      follow(id);
    },
    undo: (id) => {
      if (asking.current) return;
      asking.current = true;
      focus.current = [];
      start.reset();
      revert.mutate(id, {
        onSuccess: (next) => follow(next.id),
        onSettled: () => {
          asking.current = false;
        },
      });
    },
  };
}
