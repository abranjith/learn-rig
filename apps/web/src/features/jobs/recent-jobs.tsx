import type { Job } from "@learn-rig/contract";
import {
  Badge,
  BuildStateBadge,
  Button,
  DEFAULT_JOB_STATUS_LABELS,
  Heading,
  Icon,
  JOB_STATUS_STYLE,
  Skeleton,
  Text,
} from "@learn-rig/ui";
import { Link } from "react-router";
import { useRecentJobs } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import { buildCopy } from "../../copy/build.js";
import * as paths from "../../routes/paths.js";
import { opLabel } from "./describe.js";

const decisions = {
  pending: activityCopy.pending,
  kept: activityCopy.kept,
  reverted: activityCopy.undone,
};

/** A build's own state says more than how its process ended: a paused one has "succeeded". */
export function JobRunBadge({ status, build }: Pick<Job, "status" | "build">) {
  if (build) return <BuildStateBadge state={build.state} labels={{ state: buildCopy.state }} />;
  const { icon, tone } = JOB_STATUS_STYLE[status];
  return (
    <Badge tone={tone}>
      <Icon name={icon} size="sm" />
      {DEFAULT_JOB_STATUS_LABELS.status[status]}
    </Badge>
  );
}

export function jobDecisionLabel(decision: Job["decision"]) {
  return decision ? decisions[decision] : "—";
}

export function RecentJobs({ rig }: { rig: string }) {
  const query = useRecentJobs(rig);
  if (query.isSuccess && !query.data.length) return null;
  return (
    <section className="space-y-3" aria-label={activityCopy.recentTasks}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level={2}>{activityCopy.recentTasks}</Heading>
        <Link className="text-accent underline" to={paths.activity(rig)}>
          {activityCopy.seeAllActivity}
        </Link>
      </div>
      {query.isPending ? (
        <Skeleton className="h-12" aria-label={activityCopy.loadingRecentTasks} />
      ) : query.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <Text tone="muted" size="sm">
            {activityCopy.loadFailed}
          </Text>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {activityCopy.retryRecentTasks}
          </Button>
        </div>
      ) : query.data.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {query.data.slice(0, 5).map((job) => (
            <li key={job.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <Link className="mr-auto text-accent underline" to={paths.activityTask(job.id)}>
                {opLabel(job.op)}
              </Link>
              <JobRunBadge status={job.status} build={job.build} />
              <Text as="span" size="sm" tone="muted">
                {jobDecisionLabel(job.decision)}
              </Text>
            </li>
          ))}
        </ul>
      ) : (
        <Text size="sm" tone="muted">
          {activityCopy.noRecent}
        </Text>
      )}
    </section>
  );
}
