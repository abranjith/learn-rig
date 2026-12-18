import { type Job, rigUuidSchema } from "@learn-rig/contract";
import {
  Button,
  Checkbox,
  formatDuration,
  formatRelative,
  Heading,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Text,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useJobs, useRigs } from "../../api/queries.js";
import { ErrorView } from "../shell/error-view.js";
import { opLabel } from "./describe.js";
import { JobRunBadge, jobDecisionLabel } from "./recent-jobs.js";

const columns = [
  "Operation",
  "Rig",
  "Status",
  "Decision",
  "Origin",
  "Started",
  "Duration",
  "Commits",
];
const cell = "px-3 py-2";
const linkClass = "text-accent underline";

function JobRow({ job, title, now }: { job: Job; title: string | undefined; now: Date }) {
  const started = job.startedAt === null ? undefined : new Date(job.startedAt);
  const duration =
    job.startedAt === null ? "—" : formatDuration((job.endedAt ?? now.getTime()) - job.startedAt);
  return (
    <tr className="border-t border-border">
      <th scope="row" className="px-3 py-2 text-left font-medium">
        <Link className={linkClass} to={`/jobs/${job.id}`}>
          {opLabel(job.op)}
        </Link>
      </th>
      <td className={cell}>
        {job.rigUuid ? (
          <Link className={linkClass} to={`/rigs/${job.rigUuid}`}>
            {title ?? job.rigId ?? job.rigUuid}
          </Link>
        ) : (
          (job.rigId ?? "—")
        )}
      </td>
      <td className={cell}>
        <JobRunBadge status={job.status} />
      </td>
      <td className={cell}>{jobDecisionLabel(job.decision)}</td>
      <td className={cell}>{job.origin === "cli" ? "CLI" : "Shell"}</td>
      <td className={cell}>
        {started ? (
          <time dateTime={started.toISOString()} title={started.toLocaleString()}>
            {formatRelative(started, now)}
          </time>
        ) : (
          "—"
        )}
      </td>
      <td className={cell}>{duration}</td>
      <td className="px-3 py-2 text-right tabular-nums">{job.commits.length}</td>
    </tr>
  );
}

export function JobsView() {
  const [params, setParams] = useSearchParams();
  const rig = rigUuidSchema.safeParse(params.get("rig")).data;
  const [needsDecision, setNeedsDecision] = useState(false);
  const id = useId();
  const rigs = useRigs();
  const jobs = useJobs({ rig });
  const all = jobs.data?.pages.flat() ?? [];
  const filtered = needsDecision ? all.filter(({ decision }) => decision === "pending") : all;
  const titles = new Map(rigs.data?.rigs.map(({ uuid, title }) => [uuid, title]));
  const now = new Date();

  return (
    <section className="space-y-4">
      <Heading level={1}>Jobs</Heading>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2">
          <Label htmlFor={`${id}-rig`}>Rig</Label>
          <Select
            value={rig ?? "all"}
            onValueChange={(value) => {
              const next = new URLSearchParams(params);
              if (value === "all") next.delete("rig");
              else next.set("rig", value);
              setParams(next);
            }}
          >
            <SelectTrigger id={`${id}-rig`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="all">All rigs</SelectItem>
              {rig && !titles.has(rig) && <SelectItem value={rig}>{rig}</SelectItem>}
              {rigs.data?.rigs.map(({ uuid, title }) => (
                <SelectItem key={uuid} value={uuid}>
                  {title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-decision`}
            checked={needsDecision}
            onCheckedChange={(checked) => setNeedsDecision(checked === true)}
          />
          <Label htmlFor={`${id}-decision`}>Needs a decision</Label>
        </div>
      </div>
      {jobs.isPending && <Skeleton className="h-40" aria-label="Loading jobs" />}
      {jobs.isError && (
        <ErrorView
          error={jobs.error}
          retry={() => void (jobs.isFetchNextPageError ? jobs.fetchNextPage() : jobs.refetch())}
        />
      )}
      {jobs.data && !filtered.length && (
        <Text>
          {all.length
            ? "No jobs on the loaded pages need a decision."
            : "No jobs yet. Run an operation from a rig's home page."}
        </Text>
      )}
      {!!filtered.length && (
        <div className="overflow-x-auto rounded-md border border-border">
          <table aria-label="Job history" className="w-full text-sm">
            <thead className="bg-surface-sunken">
              <tr>
                {columns.map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className={label === "Commits" ? "px-3 py-2 text-right" : "px-3 py-2 text-left"}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((job) => (
                <JobRow
                  key={job.id}
                  job={job}
                  title={job.rigUuid ? titles.get(job.rigUuid) : undefined}
                  now={now}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {jobs.hasNextPage && (
        <Button
          variant="outline"
          disabled={jobs.isFetching}
          onClick={() => void jobs.fetchNextPage()}
        >
          {jobs.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </section>
  );
}
