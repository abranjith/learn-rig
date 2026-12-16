import { Button, JobStatus, Skeleton, Text } from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { jobPending, rigListKey, useCancelJob, type useJob } from "../../api/queries.js";
import { ErrorView } from "../shell/error-view.js";
import type { AvailableRig } from "./topic-list.js";

const meaning: Record<number, string> = {
  1: "The operation failed. The rig is unchanged.",
  2: "The operation received invalid input.",
  3: "A prerequisite is missing, such as a Git repository, source, or agent, or the rig is locked.",
};

export function JobTracker({
  query,
  rig,
}: {
  query: ReturnType<typeof useJob>;
  rig: AvailableRig;
}) {
  const client = useQueryClient();
  const cancel = useCancelJob();
  const refreshed = useRef<string | undefined>(undefined);
  const job = query.data;
  const finished = job && !jobPending(job.status) ? job.id : undefined;
  useEffect(() => {
    if (!finished || refreshed.current === finished) return;
    refreshed.current = finished;
    void client.invalidateQueries({ queryKey: ["rig"] });
    void client.invalidateQueries({ queryKey: rigListKey });
    void client.invalidateQueries({ queryKey: ["search"] });
  }, [finished, client]);
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  if (!job) return <Skeleton className="h-16" aria-label="Loading job" />;
  const command =
    job.op === "revise" ? `rig revise ${rig.id} "${job.args.note ?? ""}"` : `rig approve ${rig.id}`;
  return (
    <div className="space-y-2">
      <JobStatus
        op={job.op === "revise" ? "Revise" : "Approve"}
        status={job.status}
        startedAt={job.startedAt ?? undefined}
        endedAt={job.endedAt ?? undefined}
        progress={
          job.progress && { done: job.progress.tasksEnded, total: job.progress.tasksStarted }
        }
        message={
          job.status === "failed" && (
            <>
              <Text>
                Exit code {job.exitCode ?? "unknown"}.{" "}
                {meaning[job.exitCode ?? 0] ?? "The job did not complete."}
              </Text>
              <Text>
                Run <code>{command}</code> in the CLI for details.
              </Text>
            </>
          )
        }
        actions={
          job.status === "running" && (
            <Button
              variant="outline"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(job.id)}
            >
              Cancel
            </Button>
          )
        }
      />
      {cancel.error && <ErrorView error={cancel.error} />}
    </div>
  );
}
