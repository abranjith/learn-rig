import { Button, JobStatus, Skeleton, Text } from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { invalidateJobContent, jobPending, useCancelJob, type useJob } from "../../api/queries.js";
import { commandHint, courseCopy, unchanged, unknownCode } from "../../copy/course.js";
import * as paths from "../../routes/paths.js";
import { cliCommand, exitMeaning, opLabel } from "../jobs/describe.js";
import { ErrorView } from "../shell/error-view.js";

export function JobTracker({
  query,
  rig,
  onFinished,
}: {
  query: ReturnType<typeof useJob>;
  rig: { id: string };
  /** Called once when the job ends, with its final status. */
  onFinished?: ((status: string) => void) | undefined;
}) {
  const client = useQueryClient();
  const cancel = useCancelJob();
  const refreshed = useRef<string | undefined>(undefined);
  const job = query.data;
  const finished = job && !jobPending(job.status) ? job.id : undefined;
  const finalStatus = finished ? job?.status : undefined;
  const notify = useRef(onFinished);
  notify.current = onFinished;
  useEffect(() => {
    if (!finished || !finalStatus || refreshed.current === finished) return;
    refreshed.current = finished;
    void invalidateJobContent(client);
    void client.invalidateQueries({ queryKey: ["jobs"] });
    notify.current?.(finalStatus);
  }, [finished, finalStatus, client]);
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  if (!job) return <Skeleton className="h-16" aria-label={courseCopy.loadingTask} />;
  const command = cliCommand(rig.id, job.op, job.args);
  return (
    <div className="space-y-2">
      <JobStatus
        op={opLabel(job.op)}
        status={job.status}
        startedAt={job.startedAt ?? undefined}
        endedAt={job.endedAt ?? undefined}
        progress={
          job.progress && { done: job.progress.tasksEnded, total: job.progress.tasksPlanned }
        }
        message={
          job.status === "failed" && (
            <>
              <Text>
                {courseCopy.exitCode} {job.exitCode ?? unknownCode}. {exitMeaning(job.exitCode)}
                {job.exitCode === 1 && job.commits.length === 0 && unchanged}
              </Text>
              <Text>
                {commandHint} <code>{command}</code>.
              </Text>
            </>
          )
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to={paths.activityTask(job.id)}>{courseCopy.openTask}</Link>
            </Button>
            {job.status === "running" && (
              <Button
                variant="outline"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate(job.id)}
              >
                {courseCopy.cancel}
              </Button>
            )}
          </>
        }
      />
      {cancel.error && <ErrorView error={cancel.error} />}
    </div>
  );
}
