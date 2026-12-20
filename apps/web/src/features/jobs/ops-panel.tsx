import type { Job, RigDetail } from "@learn-rig/contract";
import { Button, Heading, Icon, type IconName, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { jobPending, useRecentJobs } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import * as paths from "../../routes/paths.js";
import { opLabel } from "./describe.js";
import { OpDialog } from "./op-dialog.js";
import { opAvailability, type RigOperation, rigOperations } from "./ops.js";

const icons: Record<RigOperation, IconName> = {
  next: "generate",
  author: "chevron-down",
  assess: "card",
  refresh: "reset",
  "bridge-add": "bridge",
  review: "review",
};

export function OpsPanel({ rig, tracked }: { rig: RigDetail; tracked?: Job | undefined }) {
  const jobs = useRecentJobs(rig.uuid);
  const busy =
    tracked && jobPending(tracked.status)
      ? tracked
      : jobs.data?.find(({ origin, status }) => origin === "shell" && jobPending(status));
  return (
    <section className="space-y-3" aria-label={activityCopy.operations}>
      <Heading level={2}>{activityCopy.operations}</Heading>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rigOperations.map((op) => {
          const state = opAvailability(rig, op, busy);
          const trigger = (
            <Button variant="outline" className="w-full justify-start" disabled={!state.enabled}>
              <Icon name={icons[op]} size="sm" /> {opLabel(op)}
            </Button>
          );
          return (
            <li key={op} className="space-y-1">
              {rig.availability === "available" ? (
                <OpDialog rig={rig} op={op} trigger={trigger} />
              ) : (
                trigger
              )}
              {state.reason && (
                <Text size="sm" tone="muted">
                  {state.reason}
                  {state.jobId && (
                    <>
                      .{" "}
                      <Link className="text-accent underline" to={paths.activityTask(state.jobId)}>
                        {activityCopy.openTask}
                      </Link>
                    </>
                  )}
                </Text>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
