import type { Profile, RigSummary } from "@learn-rig/contract";
import { Heading, Skeleton, Text } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useRigs } from "../../api/queries.js";
import { cli } from "../../copy/cli.js";
import { homeCopy } from "../../copy/home.js";
import { RunningCreations } from "../create-course/running-creations.js";
import { AddRigDialog } from "../library/add-rig-dialog.js";
import { ErrorView } from "../shell/error-view.js";
import { CourseCard } from "./course-card.js";
import { courseTint } from "./models.js";
import { useAcceptsAccent } from "./tint.js";

/** Courses sorted by title: the order that also picks each card's tint. */
export function sortCourses(rigs: readonly RigSummary[]) {
  return rigs.toSorted((a, b) => a.title.localeCompare(b.title));
}

/**
 * Your courses with Add a course. `?add=course` opens the Add dialog once and is then removed
 * from the URL.
 */
export function CourseGrid({
  profile,
  primary,
  quiet = false,
}: {
  profile: Profile | undefined;
  /**
   * Whether Add a course is the page's ink button. By default it is only when there are no
   * courses; pass `false` when something else on the page already carries the ink.
   */
  primary?: boolean | undefined;
  /** Leaves out the heading, the button and the empty text, because the page says it already. */
  quiet?: boolean;
}) {
  const rigs = useRigs();
  const accepts = useAcceptsAccent();
  const [params, setParams] = useSearchParams();
  const [addOpen, setAddOpen] = useState(params.get("add") === "course");
  const [added, setAdded] = useState<string>();
  const [needsGit, setNeedsGit] = useState(false);
  useEffect(() => {
    if (params.get("add") !== "course") return;
    setAddOpen(true);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("add");
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);
  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [added]);
  const empty = rigs.data?.rigs.length === 0;
  return (
    <section aria-label={homeCopy.library} id="your-courses" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        {!quiet && <Heading level={2}>{homeCopy.library}</Heading>}
        <AddRigDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          trigger={!quiet}
          primary={primary ?? empty}
          onAdded={(rig) => {
            setAdded(rig.uuid);
            setNeedsGit(rig.insideGitRepository === false);
          }}
        />
      </div>
      {needsGit && (
        <Text role="status">
          {homeCopy.git} <code>{cli.init}</code>.
        </Text>
      )}
      <RunningCreations />
      {rigs.isPending && <Skeleton className="h-32" aria-label={homeCopy.loading} />}
      {rigs.isError && <ErrorView error={rigs.error} retry={() => void rigs.refetch()} />}
      {rigs.data && (
        <>
          {empty ? (
            !quiet && <Text className="text-lg">{homeCopy.empty}</Text>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
              {sortCourses(rigs.data.rigs).map((rig, index) => (
                <li key={rig.uuid}>
                  <CourseCard
                    rig={rig}
                    progress={profile?.rigs.find((entry) => entry.uuid === rig.uuid)}
                    tint={courseTint(rig, index, accepts)}
                    added={added === rig.uuid}
                  />
                </li>
              ))}
            </ul>
          )}
          {rigs.data.unreadable.length > 0 && (
            <details className="space-y-2">
              <summary className="cursor-pointer font-semibold">
                {homeCopy.unreadableFolders}
              </summary>
              <ul>
                {rigs.data.unreadable.map(({ path, message }) => (
                  <li key={path}>
                    <code>{path}</code> · {message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
