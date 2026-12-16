import { Heading, Skeleton, Text } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { useRigs } from "../../api/queries.js";
import { ErrorView } from "../shell/error-view.js";
import { AddRigDialog } from "./add-rig-dialog.js";
import { RigCard } from "./rig-card.js";

export function LibraryView() {
  const rigs = useRigs();
  const [added, setAdded] = useState<string>();
  const [needsGit, setNeedsGit] = useState(false);
  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [added]);
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Heading level={1}>Library</Heading>
        <AddRigDialog
          onAdded={(rig) => {
            setAdded(rig.uuid);
            setNeedsGit(rig.insideGitRepository === false);
          }}
        />
      </div>
      {needsGit && (
        <Text role="status">
          Content operations need <code>--git-init</code> or the <code>git-init always</code>{" "}
          setting for the added rig.
        </Text>
      )}
      {rigs.isPending && <Skeleton className="h-32" aria-label="Loading library" />}
      {rigs.isError && <ErrorView error={rigs.error} retry={() => void rigs.refetch()} />}
      {rigs.data && (
        <>
          {rigs.data.rigs.length === 0 ? (
            <div className="space-y-2">
              <Heading level={2}>No rigs yet</Heading>
              <Text>
                Create one with <code>rig new &lt;id&gt;</code>.
              </Text>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rigs.data.rigs
                .toSorted((a, b) => a.title.localeCompare(b.title))
                .map((rig) => (
                  <li key={rig.uuid}>
                    <RigCard rig={rig} added={added === rig.uuid} />
                  </li>
                ))}
            </ul>
          )}
          {rigs.data.unreadable.length > 0 && (
            <section className="space-y-2">
              <Heading level={2}>Unreadable folders</Heading>
              <ul>
                {rigs.data.unreadable.map(({ path, message }) => (
                  <li key={path}>
                    <code>{path}</code> · {message}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}
