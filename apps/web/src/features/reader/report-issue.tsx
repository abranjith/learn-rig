import type { FlagTarget } from "@learn-rig/contract";
import { Button, ReportIssueDialog, Text } from "@learn-rig/ui";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useRecordFlag } from "../../api/queries.js";
import { lessonCopy } from "../../copy/lesson.js";

export interface ReportTarget {
  target: FlagTarget;
  contentHash: string;
  subject: string;
  trigger: HTMLElement | null;
}

export function ReportIssue({
  rig,
  node,
  report,
  onClose,
  onReload,
  onRecorded,
}: {
  rig: string;
  node: string;
  report: ReportTarget;
  onClose: () => void;
  onReload: () => Promise<unknown>;
  /** Called after the flag is stored, before the dialog closes. */
  onRecorded?: (() => void) | undefined;
}) {
  const record = useRecordFlag(rig);
  const stale = record.error instanceof ApiError && record.error.code === "stale_content";
  return (
    <ReportIssueDialog
      open
      subject={report.subject}
      pending={record.isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        report.trigger?.focus();
      }}
      onSubmit={async (data) => {
        await record.mutateAsync({
          ...data,
          nodeId: node,
          target: report.target,
          contentHash: report.contentHash,
        });
        onRecorded?.();
        onClose();
      }}
      error={
        record.error && (
          <div className="space-y-2">
            <Text>{describeApiError(record.error)}</Text>
            {stale && (
              <Button type="button" variant="outline" onClick={() => void onReload().then(onClose)}>
                {lessonCopy.reload}
              </Button>
            )}
          </div>
        )
      }
    />
  );
}
