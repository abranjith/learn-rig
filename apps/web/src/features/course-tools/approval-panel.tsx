import { Button, Card, CardContent, CardHeader, Heading, Text } from "@learn-rig/ui";
import { useStartJob } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import type { AvailableRig } from "../course/types.js";
import { ErrorView } from "../shell/error-view.js";
import { ReviseDialog } from "./revise-dialog.js";

export function ApprovalPanel({
  rig,
  busy,
  onStarted,
}: {
  rig: AvailableRig;
  busy: boolean;
  onStarted: (id: string) => void;
}) {
  const start = useStartJob();
  const { status, pendingChanges } = rig.curriculum;
  if (status !== "proposed" && !pendingChanges.length) return null;
  const proposed = status === "proposed";
  const disabled = busy || start.isPending;
  return (
    <Card>
      <CardHeader>
        <Heading level={2}>{proposed ? courseCopy.outlineReady : courseCopy.reviewChanges}</Heading>
      </CardHeader>
      <CardContent className="space-y-3">
        {proposed && <Text>{courseCopy.approveHint}</Text>}
        {!!pendingChanges.length && (
          <ul className="list-disc pl-5">
            {pendingChanges.map((change, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Pending changes are static and can repeat.
              <li key={`${index}-${change}`}>{change}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={disabled}
            onClick={() =>
              start.mutate(
                { op: "approve", rig: rig.uuid, args: {} },
                { onSuccess: (job) => onStarted(job.id) },
              )
            }
          >
            {courseCopy.approveOutline}
          </Button>
          <ReviseDialog
            disabled={disabled}
            error={start.variables?.op === "revise" ? start.error : null}
            onSubmit={(note, close) =>
              start.mutate(
                { op: "revise", rig: rig.uuid, args: { note } },
                {
                  onSuccess: (job) => {
                    close();
                    onStarted(job.id);
                  },
                },
              )
            }
          />
        </div>
        {start.error && start.variables?.op === "approve" && <ErrorView error={start.error} />}
      </CardContent>
    </Card>
  );
}
