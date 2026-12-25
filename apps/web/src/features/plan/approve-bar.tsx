import type { BuildRequestArgs, PlanResponse } from "@learn-rig/contract";
import { Button, Heading, Input, Label, Switch, Text } from "@learn-rig/ui";
import { type ReactNode, useId, useRef, useState } from "react";
import { useStartBuild } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import { buildCopy } from "../../copy/build.js";
import { messages } from "../../copy/errors.js";
import { planCopy as copy } from "../../copy/plan.js";
import { updateCopy } from "../../copy/update.js";
import { ErrorView } from "../shell/error-view.js";
import { SECTION } from "./edits.js";
import { type PlanState, unfinishedParts } from "./state.js";

const BUTTON: Partial<Record<PlanState, string>> = {
  draft: copy.approveAndBuild,
  ready: copy.buildCourse,
  partial: copy.continueBuilding,
};

/** Why the plan can't be approved yet. */
function approvalProblem({ status, approval, size }: PlanResponse["plan"]): string | undefined {
  if (status !== "proposed") return undefined;
  if (approval.withoutSource.length > 0) return copy.blockedByTopics(approval.withoutSource.length);
  return approval.unusableSites.length > 0 || size.topics === 0 ? copy.blocked : undefined;
}

/** Why the waiting changes can't be approved, or why nothing can start now. */
function updateProblem({ update }: PlanResponse, state: PlanState): string | undefined {
  if (state === "building" || state === "waiting") return messages.get("build_running");
  return update?.attention.some(({ kind }) => kind === "no-source")
    ? updateCopy.approveDisabled
    : undefined;
}

/** What a build still writes. A draft can have lessons too, from before it was changed. */
function remaining({ plan, update }: PlanResponse) {
  const now = remainingNow(plan);
  if (update === null) return now;
  return {
    parts: now.parts + update.parts.length,
    lessons: now.lessons + update.size.lessons,
  };
}
function remainingNow(plan: PlanResponse["plan"]) {
  if (plan.parts.every(({ done }) => done === 0)) return plan.size;
  const parts = unfinishedParts(plan);
  return {
    parts: parts.length,
    lessons: parts
      .filter(({ unit }) => unit === "lesson")
      .reduce((sum, { lessons, done }) => sum + lessons - done, 0),
  };
}

function BuildForm({
  response,
  state,
  label,
  disabled,
  busy = false,
  gitInit,
  limit: lastLimit,
  unsentAnswers,
  onStarted,
  children,
}: {
  response: PlanResponse;
  state: PlanState;
  label: string;
  disabled: boolean;
  /** Another task works on the course. */
  busy?: boolean;
  gitInit: boolean;
  limit: number | undefined;
  /** Answers the learner typed that no request has taken to the agent. */
  unsentAnswers: number;
  onStarted: () => void;
  children: ReactNode;
}) {
  const { rig, plan, build, update } = response;
  const start = useStartBuild();
  /** A second click can come before the first one has disabled the button. */
  const asking = useRef(false);
  const [pause, setPause] = useState<boolean>();
  const [typed, setTyped] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const pauseAfterPart = pause ?? build?.pauseAfterPart ?? false;
  const limit = typed ?? (lastLimit === undefined ? "" : String(lastLimit));
  const problem = update === null ? approvalProblem(plan) : updateProblem(response, state);
  const { lessons, parts } = remaining(response);
  return (
    <div className="space-y-4">
      {/* The dialog among the buttons has a form of its own, so it must stay outside this one. */}
      <form
        id={`${id}-form`}
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || problem || start.isPending || asking.current) return;
          const maxTotalUsd = limit.trim() === "" ? undefined : Number(limit);
          if (maxTotalUsd !== undefined && !(maxTotalUsd > 0 && Number.isFinite(maxTotalUsd))) {
            setInvalid(true);
            return;
          }
          const args: BuildRequestArgs = {
            ...(state === "draft" || update !== null ? { approve: true } : {}),
            pauseAfterPart,
            ...(maxTotalUsd === undefined ? {} : { maxTotalUsd }),
          };
          asking.current = true;
          start.mutate(
            { rig: rig.uuid, args, ...(gitInit ? { flags: { gitInit: true } } : {}) },
            {
              onSuccess: onStarted,
              onSettled: () => {
                asking.current = false;
              },
            },
          );
        }}
      >
        <div className="flex items-center gap-3">
          <Switch id={`${id}-pause`} checked={pauseAfterPart} onCheckedChange={setPause} />
          <Label className="leading-normal" htmlFor={`${id}-pause`}>
            {buildCopy.pauseAfterPart}
          </Label>
        </div>
        {/* A limit from the last build is in use, so it must be seen. */}
        <details open={lastLimit !== undefined || invalid || undefined}>
          <summary className="cursor-pointer py-2">{copy.advanced}</summary>
          <div className="space-y-2">
            <Label htmlFor={`${id}-limit`}>{copy.spendingLimit}</Label>
            <Input
              id={`${id}-limit`}
              className="max-w-40"
              inputMode="decimal"
              autoComplete="off"
              value={limit}
              aria-invalid={invalid}
              aria-describedby={`${id}-limit-hint`}
              onChange={(event) => {
                setTyped(event.target.value);
                setInvalid(false);
              }}
            />
            <Text
              id={`${id}-limit-hint`}
              size="sm"
              tone="muted"
              {...(invalid ? { role: "alert" } : {})}
            >
              {invalid ? copy.spendingInvalid : copy.spendingHint}
            </Text>
          </div>
        </details>
      </form>
      {unsentAnswers > 0 && <Text>{copy.answersUnsent(unsentAnswers)}</Text>}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button
          type="submit"
          form={`${id}-form`}
          disabled={disabled || problem !== undefined || start.isPending}
          aria-describedby={`${id}-hint`}
        >
          {label}
        </Button>
        {children}
      </div>
      <Text id={`${id}-hint`} size="sm" tone="muted">
        {problem ?? (busy ? activityCopy.busy : parts > 0 && copy.cost(lessons, parts))}
      </Text>
      {start.error && <ErrorView error={start.error} />}
    </div>
  );
}

/** The end of the plan: approve and build it, or ask for changes. */
export function ApproveBar({
  state,
  children,
  ...props
}: Omit<Parameters<typeof BuildForm>[0], "label">) {
  const { update } = props.response;
  // Changes that no longer apply can only be discarded or asked for again.
  const label =
    update === null ? BUTTON[state] : update.problems.length > 0 ? undefined : copy.approveAndBuild;
  return (
    <section
      aria-labelledby={SECTION.approval}
      className="space-y-4 rounded-xl border border-border bg-surface p-4"
    >
      <Heading level={2} id={SECTION.approval} tabIndex={-1}>
        {copy.nextStep}
      </Heading>
      {label === undefined ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{children}</div>
      ) : (
        <BuildForm {...props} state={state} label={label}>
          {children}
        </BuildForm>
      )}
    </section>
  );
}
