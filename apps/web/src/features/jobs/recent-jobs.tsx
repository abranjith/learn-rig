import type { Job } from "@learn-rig/contract";
import {
  Badge,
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
import { opLabel } from "./describe.js";

const decisions = { pending: "Pending", kept: "Kept", reverted: "Reverted" };

export function JobRunBadge({ status }: { status: Job["status"] }) {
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
  return (
    <section className="space-y-3" aria-label="Recent jobs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level={2}>Recent jobs</Heading>
        <Link className="text-accent underline" to={`/jobs?${new URLSearchParams({ rig })}`}>
          All jobs for this rig
        </Link>
      </div>
      {query.isPending ? (
        <Skeleton className="h-12" aria-label="Loading recent jobs" />
      ) : query.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <Text tone="muted" size="sm">
            Could not load recent jobs.
          </Text>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Retry recent jobs
          </Button>
        </div>
      ) : query.data.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {query.data.slice(0, 5).map((job) => (
            <li key={job.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <Link className="mr-auto text-accent underline" to={`/jobs/${job.id}`}>
                {opLabel(job.op)}
              </Link>
              <JobRunBadge status={job.status} />
              <Text as="span" size="sm" tone="muted">
                {jobDecisionLabel(job.decision)}
              </Text>
            </li>
          ))}
        </ul>
      ) : (
        <Text size="sm" tone="muted">
          No jobs for this rig yet.
        </Text>
      )}
    </section>
  );
}
