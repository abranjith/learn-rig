import type { Job, RigDetail } from "@learn-rig/contract";
import { Heading, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { useChildJobs, useJob } from "../../api/queries.js";
import { activityCopy, buildCopy } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { DecisionBar } from "./changes-view.js";
import { opLabel } from "./describe.js";
import { JobRunBadge } from "./recent-jobs.js";

const undoText = {
  build: {
    keep: buildCopy.keepEverything,
    undo: buildCopy.undoBuild,
    title: buildCopy.undoTitle,
    body: buildCopy.undoBody,
    confirm: buildCopy.undoBuild,
  },
  revise: {
    keep: buildCopy.keepEverything,
    undo: activityCopy.undo,
    title: activityCopy.undoTheseChanges,
    body: activityCopy.undoAll,
    confirm: activityCopy.confirmUndo,
  },
};
const hasParts = (op: string): op is keyof typeof undoText => Object.hasOwn(undoText, op);

function partTitle({ op, args }: Job, course: RigDetail | undefined) {
  const phase =
    course?.availability === "available"
      ? course.phases.find(({ id }) => id === args.phase)
      : undefined;
  return phase?.title ?? opLabel(op);
}

/** The jobs inside a job, in the order they ran, and one decision for all of them. */
export function BuildParts({
  job,
  course,
  live,
}: {
  job: Job;
  course: RigDetail | undefined;
  live: boolean;
}) {
  const { data = [] } = useChildJobs(job.id, { enabled: hasParts(job.op), live });
  // Approving the plan writes nothing, so it's only worth a line when it went wrong.
  const parts = data.filter(({ op, status }) => op !== "approve" || status === "failed");
  if (!hasParts(job.op) || data.length === 0) return null;
  return (
    <section className="space-y-3" aria-label={buildCopy.parts}>
      <Heading level={2}>{buildCopy.parts}</Heading>
      <ol className="divide-y divide-border rounded-md border border-border empty:hidden">
        {parts.map((part) => (
          <li key={part.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <Link className="mr-auto text-accent underline" to={paths.activityTask(part.id)}>
              {partTitle(part, course)}
            </Link>
            <JobRunBadge status={part.status} build={part.build} />
          </li>
        ))}
      </ol>
      {job.commits.length === 0 && job.decision !== null && (
        <DecisionBar job={job} text={undoText[job.op]} />
      )}
    </section>
  );
}

/** From a part to the job it belongs to. */
export function PartOf({ parent }: { parent: string }) {
  const job = useJob(parent).data;
  return (
    <Text>
      {buildCopy.partOf}{" "}
      <Link className="text-accent underline" to={paths.activityTask(parent)}>
        {job ? opLabel(job.op) : parent}
      </Link>
    </Text>
  );
}
