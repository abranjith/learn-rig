import { Button, Icon } from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { jobPending, useJob } from "../../api/queries.js";
import { deeperLink, depthLabel, writeDepth } from "../../copy/index.js";
import { lessonCopy } from "../../copy/lesson.js";
import * as paths from "../../routes/paths.js";
import { OpDialog } from "../jobs/op-dialog.js";
import { JobTracker } from "../rig-home/job-tracker.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { nextNode } from "./next-node.js";

export function HandOff({
  rig,
  node,
  deeper,
  writeNext,
  children,
}: {
  rig: AvailableRig;
  node: string;
  deeper?: string | undefined;
  writeNext?: { id: string; label: string } | undefined;
  children?: ReactNode;
}) {
  const next = nextNode(rig, node);
  const [tracking, setTracking] = useState<{ id: string; level: string; dryRun: boolean }>();
  const tracker = useJob(tracking?.id);
  const client = useQueryClient();
  const navigate = useNavigate();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (
    <div className="space-y-4">
      {children}
      <div className="flex flex-wrap gap-2">
        {next && (
          <Button asChild>
            <Link to={paths.lesson(rig.uuid, next.id, next.level)}>
              {lessonCopy.nextTopic} {next.title}
            </Link>
          </Button>
        )}
        {deeper && (
          <Button variant="outline" asChild>
            <Link preventScrollReset to={paths.lesson(rig.uuid, node, deeper)}>
              {deeperLink(depthLabel(rig.manifest.levels, Number(deeper.slice(1))))}
            </Link>
          </Button>
        )}
        {writeNext && (
          <OpDialog
            rig={rig}
            op="author"
            fixed={{ node, level: writeNext.id }}
            trigger={
              <Button
                variant="outline"
                disabled={!!tracking && (tracker.isPending || jobPending(tracker.data?.status))}
              >
                <Icon name="generate" size="sm" /> {writeDepth(writeNext.label)}
              </Button>
            }
            onStarted={(job, request) =>
              setTracking({
                id: job.id,
                level: writeNext.id,
                dryRun: request.flags?.dryRun === true,
              })
            }
          />
        )}
      </div>
      {tracking && (
        <JobTracker
          rig={rig}
          query={tracker}
          onFinished={async (status) => {
            if (status !== "succeeded" || tracking.dryRun) return;
            await Promise.all([
              client.invalidateQueries({ queryKey: ["node"] }),
              client.invalidateQueries({ queryKey: ["layer", rig.uuid, node, tracking.level] }),
            ]);
            if (mounted.current)
              void navigate(paths.lesson(rig.uuid, node, tracking.level), {
                preventScrollReset: true,
              });
          }}
        />
      )}
    </div>
  );
}
