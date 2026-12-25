import type { Job, JobChanges } from "@learn-rig/contract";
import {
  AppendixSection,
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
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.js";
import {
  invalidateCourse,
  jobPending,
  useAckJob,
  useJob,
  useJobChanges,
  useRevertJob,
} from "../../api/queries.js";
import { activityCopy, changeCounts, changesUndone, undoHint } from "../../copy/activity.js";
import { progressCopy } from "../../copy/progress.js";
import * as paths from "../../routes/paths.js";
import { JobTracker } from "../course-tools/job-tracker.js";
import { ErrorView } from "../shell/error-view.js";

const missing = activityCopy.missingCommit;
const offBranch = activityCopy.offBranch;

function CommitDiff({ commit }: { commit: JobChanges["commits"][number] }) {
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <Heading level={3}>{commit.subject || commit.scope || activityCopy.commit}</Heading>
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
              {activityCopy.truncatedDiff}
            </Text>
          )}
          <DiffView files={commit.files} />
        </>
      )}
    </div>
  );
}

interface DecisionText {
  readonly keep: string;
  readonly undo: string;
  readonly title: string;
  readonly body: string;
  readonly confirm: string;
}

/** Keep and Undo for a job with changes. `ready` is false while undoing can't work yet. */
export function DecisionBar({
  job,
  ready = true,
  reason,
  text,
}: {
  job: Job;
  ready?: boolean;
  reason?: string | undefined;
  text: DecisionText;
}) {
  const client = useQueryClient();
  const keep = useAckJob();
  const revert = useRevertJob();
  const [open, setOpen] = useState(false);
  const [revertId, setRevertId] = useState<string>();
  const tracker = useJob(revertId);
  const revertStatus = tracker.data?.status;
  const reverting = !!revertId && (!revertStatus || jobPending(revertStatus)) && !tracker.isError;
  const pending = job.decision === "pending" && !jobPending(job.status);
  const error = keep.error ?? revert.error;
  const failed = revertStatus && !jobPending(revertStatus) && revertStatus !== "succeeded";
  return (
    <div className="space-y-2">
      {job.decision === "kept" && <Text>{activityCopy.changesKept}</Text>}
      {job.decision === "reverted" && (
        <Text>
          {changesUndone}
          {job.revertJobId && (
            <>
              {" "}
              <Link className="text-accent underline" to={paths.activityTask(job.revertJobId)}>
                {activityCopy.openTask}
              </Link>
            </>
          )}
        </Text>
      )}
      {revertId && job.decision !== "reverted" && (
        <div className="space-y-2">
          {reverting && <Text role="status">{activityCopy.undoingChanges}</Text>}
          {failed && <Text role="status">{activityCopy.undoFailed}</Text>}
          <JobTracker
            query={tracker}
            rig={{ id: job.rigId ?? job.rigUuid ?? activityCopy.course }}
            onFinished={(status) => {
              if (status === "succeeded")
                void client.invalidateQueries({ queryKey: ["job", job.id] });
              if (status === "succeeded" && job.rigUuid) void invalidateCourse(client, job.rigUuid);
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
              <Icon name="keep" size="sm" /> {text.keep}
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  disabled={!ready || !!reason || reverting || keep.isPending || revert.isPending}
                >
                  <Icon name="revert" size="sm" /> {text.undo}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{text.title}</DialogTitle>
                  <DialogDescription>{text.body}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">{activityCopy.cancel}</Button>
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
                    {text.confirm}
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

function useChanges(job: Job, commitCount: number, wanted = true) {
  const query = useJobChanges(job.id, {
    enabled: wanted && job.status !== "queued" && commitCount > 0,
    commitCount,
  });
  const loaded = query.isError ? undefined : query.data;
  const reason = loaded?.commits.some(({ state }) => state === "missing")
    ? activityCopy.missingCommitHint
    : loaded?.commits.some(({ onBranch }) => !onBranch)
      ? activityCopy.offBranchHint
      : undefined;
  return { query, loaded, reason };
}
type Changes = ReturnType<typeof useChanges>;

const countsText = ({ totals }: JobChanges) =>
  changeCounts(totals.commits, totals.files, totals.additions, totals.deletions);

function ChangesProblem({ query }: Pick<Changes, "query">) {
  if (query.error instanceof ApiError && query.error.code === "rig_unavailable")
    return (
      <Text role="alert">
        {activityCopy.missingFolder}{" "}
        <Link className="text-accent underline" to={paths.home()}>
          {activityCopy.openHome}
        </Link>
      </Text>
    );
  return <ErrorView error={query.error} retry={() => void query.refetch()} />;
}

function ChangedFiles({ loaded }: Pick<Changes, "loaded">) {
  if (!loaded) return <Skeleton className="h-16" aria-label={activityCopy.loadingChanges} />;
  return (
    <div className="space-y-3">
      <Text className="tabular-nums">{countsText(loaded)}</Text>
      {loaded.commits.map((commit) => (
        <CommitDiff key={commit.sha} commit={commit} />
      ))}
    </div>
  );
}

/** Whether to keep what a task wrote, and a closed section with the files. */
export function ChangesView({
  job,
  commitCount,
  children,
}: {
  job: Job;
  commitCount: number;
  /** Sections between the decision and the files. */
  children?: ReactNode;
}) {
  const { query, loaded, reason } = useChanges(job, commitCount);
  return (
    <>
      {query.isError ? (
        <ChangesProblem query={query} />
      ) : (
        job.decision !== null && (
          <DecisionBar
            job={job}
            ready={loaded !== undefined}
            reason={reason}
            text={{
              keep: activityCopy.keep,
              undo: activityCopy.undo,
              title: activityCopy.undoTheseChanges,
              body: undoHint(loaded?.totals.files ?? 0),
              confirm: activityCopy.confirmUndo,
            }}
          />
        )
      )}
      {children}
      {!query.isError && (
        <AppendixSection
          icon="source"
          tone="neutral"
          title={progressCopy.files}
          hint={loaded ? countsText(loaded) : progressCopy.filesHint}
          lazy
        >
          <ChangedFiles loaded={loaded} />
        </AppendixSection>
      )}
    </>
  );
}

/** The files of one stage; nothing is loaded until they are asked for. */
export function FilesOnDemand({ job }: { job: Job }) {
  const [wanted, setWanted] = useState(false);
  const { query, loaded } = useChanges(job, job.commits.length, wanted);
  return (
    <details
      className="text-sm"
      onToggle={(event) => {
        if (event.currentTarget.open) setWanted(true);
      }}
    >
      <summary className="min-h-11 cursor-pointer content-center text-fg-muted">
        {progressCopy.files}
      </summary>
      {wanted &&
        (query.isError ? <ChangesProblem query={query} /> : <ChangedFiles {...{ loaded }} />)}
    </details>
  );
}
