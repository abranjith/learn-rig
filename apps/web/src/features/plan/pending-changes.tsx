import type { PlanResponse } from "@learn-rig/contract";
import { Button, Heading, Text } from "@learn-rig/ui";
import { planCopy as copy } from "../../copy/plan.js";
import { shortList } from "./short-list.js";
import { waitingSites } from "./state.js";

/** Sites an approved course gets once the learner approves them, when nothing else waits. */
export function PendingSites({
  response: { plan, update },
  approve,
}: {
  response: PlanResponse;
  /** Undefined while the course is being built. */
  approve: { readonly disabled: boolean; readonly start: () => void } | undefined;
}) {
  const sites = plan.status === "approved" && update === null ? waitingSites(plan) : [];
  if (sites.length === 0) return null;
  return (
    <section
      aria-labelledby="plan-pending-sites"
      className="space-y-3 rounded-xl border border-border bg-surface p-4"
    >
      <Heading level={2} id="plan-pending-sites">
        {copy.changesReady}
      </Heading>
      <Text>{copy.changesHint}</Text>
      <Text className="wrap-anywhere">{copy.allowSites(shortList(sites), sites.length)}</Text>
      {approve && (
        <Button disabled={approve.disabled} onClick={approve.start}>
          {copy.approveChanges}
        </Button>
      )}
    </section>
  );
}
