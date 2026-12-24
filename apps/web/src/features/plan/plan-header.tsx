import type { PlanResponse } from "@learn-rig/contract";
import { Badge, type BadgeTone, Checkbox, Heading, Highlight, Label, Text } from "@learn-rig/ui";
import { useId } from "react";
import { planCopy as copy } from "../../copy/plan.js";
import { SECTION } from "./edits.js";
import type { PlanState } from "./state.js";

const TONE: Record<PlanState, BadgeTone> = {
  draft: "yellow",
  building: "info",
  waiting: "neutral",
  changes: "yellow",
  ready: "mint",
  partial: "mint",
  complete: "success",
};

export function PlanHeader({ response, state }: { response: PlanResponse; state: PlanState }) {
  const { rig, plan } = response;
  const { chapters, topics, parts, lessons } = plan.size;
  const hint =
    state === "complete"
      ? copy.hint.complete
      : plan.status === "proposed"
        ? copy.hint.draft
        : copy.hint.approved;
  return (
    <header className="space-y-3">
      <Heading level={1} className="text-balance wrap-anywhere">
        <Highlight>{copy.heading(rig.title)}</Highlight>
      </Heading>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge data-testid="plan-state" tone={TONE[state]}>
          {copy.state[state]}
        </Badge>
        <Text>{copy.size(chapters, topics, parts, lessons)}</Text>
      </div>
      <Text tone="muted">{hint}</Text>
      {state === "draft" && (
        <a className="inline-block py-2 underline" href={`#${SECTION.approval}`}>
          {copy.goToApproval}
        </a>
      )}
    </header>
  );
}

/** Asks before learn-rig makes the course folder a Git repository. Off until the learner agrees. */
export function GitConsent({
  agreed,
  onChange,
}: {
  agreed: boolean;
  onChange: (agreed: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="flex items-center gap-3">
        <Checkbox
          id={id}
          checked={agreed}
          aria-describedby={`${id}-hint`}
          onCheckedChange={(checked) => onChange(checked === true)}
        />
        <Label className="py-2 leading-normal" htmlFor={id}>
          {copy.git}
        </Label>
      </div>
      <Text id={`${id}-hint`} size="sm" tone="muted">
        {copy.gitHint}
      </Text>
    </div>
  );
}
