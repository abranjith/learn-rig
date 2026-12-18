import type { Job, JobChanges } from "@learn-rig/contract";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DiffView,
  Heading,
  Icon,
  Skeleton,
  Text,
} from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.js";
import { jobPending, useAckJob, useJob, useJobChanges, useRevertJob } from "../../api/queries.js";
import { JobTracker } from "../rig-home/job-tracker.js";
import { ErrorView } from "../shell/error-view.js";

const missing = "This commit is no longer in the repository.";
const offBranch = "This commit is not on the current branch, so it cannot be reverted from here.";

function CommitDiff({ commit }: { commit: JobChanges["commits"][number] }) {
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <Heading level={3}>{commit.subject || commit.scope || "Commit"}</Heading>
      <Text size="sm" className="text-fg-muted">
        {commit.scope && commit.scope !== commit.subject ? `${commit.scope} · ` : ""}
        <code className="font-mono" title={commit.sha}>
          {commit.sha.slice(0, 7)}
        </code>
      </Text>
      {commit.state === "missing" ? (
        <Text>{missing}</Text>
      ) : (
        <>
          {!commit.onBranch && <Text>{offBranch}</Text>}
          {commit.truncated && (
            <Text size="sm" className="text-fg-muted">
              Some diff lines were omitted.
            </Text>
          )}
          <DiffView files={commit.files} />
        </>
      )}
    </div>
  );
}

function DecisionBar({ job, data }: { job: Job; data: JobChanges | undefined }) {
  const client = useQueryClient();
  const keep = useAckJob();
  const revert = useRevertJob();
  const [open, setOpen] = useState(false);
  const [revertId, setRevertId] = useState<string>();
  const tracker = useJob(revertId);
  const revertStatus = tracker.data?.status;
  const reverting = !!revertId && (!revertStatus || jobPending(revertStatus)) && !tracker.isError;
  const pending = job.decision === "pending" && !jobPending(job.status);
  const reason = data?.commits.some(({ state }) => state === "missing")
    ? "Revert is unavailable because a commit is missing."
    : data?.commits.some(({ onBranch }) => !onBranch)
      ? "Revert is unavailable because a commit is off the current branch."
      : undefined;
  const error = keep.error ?? revert.error;
  const failed = revertStatus && !jobPending(revertStatus) && revertStatus !== "succeeded";
  return (
    <div className="space-y-2">
      {job.decision === "kept" && <Text>Changes kept</Text>}
      {job.decision === "reverted" && (
        <Text>
          Changes reverted
          {job.revertJobId && (
            <>
              {" "}
              by job{" "}
              <Link className="text-accent underline" to={`/jobs/${job.revertJobId}`}>
                {job.revertJobId}
              </Link>
            </>
          )}
        </Text>
      )}
      {revertId && job.decision !== "reverted" && (
        <div className="space-y-2">
          {reverting && <Text role="status">Reverting…</Text>}
          {failed && <Text role="status">Revert was refused or failed.</Text>}
          <JobTracker
            query={tracker}
            rig={{ id: job.rigId ?? job.rigUuid ?? "<rig>" }}
            onFinished={(status) => {
              if (status === "succeeded")
                void client.invalidateQueries({ queryKey: ["job", job.id] });
              void client.invalidateQueries({ queryKey: ["jobs"] });
            }}
          />
        </div>
      )}
      {pending && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={reverting || keep.isPending || revert.isPending}
              onClick={() => {
                revert.reset();
                keep.mutate(job.id);
              }}
            >
              <Icon name="keep" size="sm" /> Keep
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  disabled={!data || !!reason || reverting || keep.isPending || revert.isPending}
                >
                  <Icon name="revert" size="sm" /> Revert
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Revert this job?</DialogTitle>
                  <DialogDescription>
                    Revert creates a new commit that restores these {data?.totals.files ?? 0} files
                    to how they were before this job. It is refused if later commits changed the
                    same files.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <Button
                    disabled={revert.isPending}
                    onClick={() => {
                      keep.reset();
                      revert.mutate(job.id, {
                        onSuccess: (started) => {
                          setRevertId(started.id);
                          setOpen(false);
                        },
                        onError: () => setOpen(false),
                      });
                    }}
                  >
                    Confirm revert
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
          {reason && (
            <Text size="sm" className="text-fg-muted">
              {reason}
            </Text>
          )}
          {error && !(error instanceof ApiError && error.code === "not_pending") && (
            <ErrorView error={error} />
          )}
        </div>
      )}
    </div>
  );
}

export function ChangesView({ job, commitCount }: { job: Job; commitCount: number }) {
  const query = useJobChanges(job.id, {
    enabled: job.status !== "queued" && commitCount > 0,
    commitCount,
  });
  const changes = query.data;
  const totals = changes?.totals;
  return (
    <section className="space-y-3" aria-label="Changes">
      <Heading level={2}>Changes</Heading>
      {query.isError ? (
        query.error instanceof ApiError && query.error.code === "rig_unavailable" ? (
          <Text role="alert">
            The rig folder is missing or not registered; changes can't be shown.{" "}
            <Link className="text-accent underline" to="/">
              Open the library
            </Link>
          </Text>
        ) : (
          <ErrorView error={query.error} retry={() => void query.refetch()} />
        )
      ) : totals ? (
        <>
          <Text className="tabular-nums">
            {totals.commits} {totals.commits === 1 ? "commit" : "commits"} · {totals.files}{" "}
            {totals.files === 1 ? "file" : "files"} · +{totals.additions} −{totals.deletions}
          </Text>
          {changes.commits.map((commit) => (
            <CommitDiff key={commit.sha} commit={commit} />
          ))}
        </>
      ) : (
        <Skeleton className="h-16" aria-label="Loading changes" />
      )}
      <DecisionBar job={job} data={query.isError ? undefined : changes} />
    </section>
  );
}
