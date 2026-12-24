import type { PlanResponse } from "@learn-rig/contract";
import { Button, Heading, Text } from "@learn-rig/ui";
import { planCopy as copy } from "../../copy/plan.js";
import { changeText, shortList } from "./describe-change.js";
import { waitingSites } from "./state.js";

/** What an approved course gets once the learner approves. */
export function PendingChanges({
  response: { plan, pendingChanges },
  approve,
}: {
  response: PlanResponse;
  /** Undefined while the course is being built. */
  approve: { readonly disabled: boolean; readonly start: () => void } | undefined;
}) {
  const sites = plan.status === "approved" ? waitingSites(plan) : [];
  if (pendingChanges.length === 0 && sites.length === 0) return null;
  return (
    <section
      aria-labelledby="plan-changes"
      className="space-y-3 rounded-xl border border-border bg-surface p-4"
    >
      <Heading level={2} id="plan-changes">
        {copy.changesReady}
      </Heading>
      <Text>{copy.changesHint}</Text>
      <ul className="list-disc space-y-1 pl-5 wrap-anywhere">
        {pendingChanges.map((change, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Waiting changes are static and can repeat.
          <li key={index}>{changeText(change, plan, pendingChanges.slice(0, index))}</li>
        ))}
        {sites.length > 0 && <li>{copy.allowSites(shortList(sites), sites.length)}</li>}
      </ul>
      {approve && (
        <Button disabled={approve.disabled} onClick={approve.start}>
          {copy.approveChanges}
        </Button>
      )}
    </section>
  );
}
