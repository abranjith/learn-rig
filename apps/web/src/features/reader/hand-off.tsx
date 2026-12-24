import { Button, Icon, NextTopicCard, Text } from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { jobPending, useJob } from "../../api/queries.js";
import { deeperLink, depthLabel, writeDepth } from "../../copy/index.js";
import { lessonCopy } from "../../copy/lesson.js";
import { mapCopy } from "../../copy/map.js";
import { updateCopy } from "../../copy/update.js";
import * as paths from "../../routes/paths.js";
import type { AvailableRig } from "../course/types.js";
import { JobTracker } from "../course-tools/job-tracker.js";
import { OpDialog } from "../jobs/op-dialog.js";
import { GoDeeperDialog } from "../plan/go-deeper.js";
import { useViewTransitions } from "../shell/use-view-transitions.js";
import { type HandOff as HandOffPlan, stageAnchor } from "./lesson-model.js";

/**
 * What follows a depth, after Check yourself and Learn more: "Go deeper" and "Write {depth}" as
 * secondary actions, and the ink Next topic card (or "Back to the course map" at the end). A next
 * topic the map still hides is called "Hidden topic", never by its title.
 */
export function HandOff({
  rig,
  node,
  plan: { next, deeper, writeNext },
}: {
  rig: AvailableRig;
  node: string;
  plan: HandOffPlan;
}) {
  const [tracking, setTracking] = useState<{ id: string; level: string; dryRun: boolean }>();
  const tracker = useJob(tracking?.id);
  const client = useQueryClient();
  const navigate = useNavigate();
  const viewTransition = useViewTransitions();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (
    <>
      <section
        id={stageAnchor("next")}
        aria-label={lessonCopy.stageNext}
        className="scroll-mt-20 space-y-3"
      >
        {(deeper || writeNext) && (
          <div className="flex flex-wrap gap-2">
            {deeper && (
              <Button variant="outline" asChild>
                <Link to={paths.lesson(rig.uuid, node, deeper)} viewTransition={viewTransition}>
                  {deeperLink(depthLabel(rig.manifest.levels, Number(deeper.slice(1))))}
                </Link>
              </Button>
            )}
            {writeNext?.plan && (
              <div className="space-y-1">
                <GoDeeperDialog
                  rig={rig}
                  preset={{ chapters: writeNext.plan, level: writeNext.id }}
                  trigger={
                    <Button variant="outline">{updateCopy.planDepth(writeNext.label)}</Button>
                  }
                />
                <Text size="sm" tone="muted">
                  {updateCopy.planDepthHint(writeNext.label)}
                </Text>
              </div>
            )}
            {writeNext && !writeNext.plan && (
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
        )}
        {next ? (
          <NextTopicCard
            asChild
            eyebrow={lessonCopy.stageNext}
            title={next.hidden ? mapCopy.hidden : next.title}
          >
            <Link
              to={paths.lesson(rig.uuid, next.id, next.level)}
              viewTransition={viewTransition}
            />
          </NextTopicCard>
        ) : (
          <NextTopicCard asChild eyebrow={lessonCopy.courseEnd} title={lessonCopy.backToCourseMap}>
            <Link to={paths.course(rig.uuid)} viewTransition={viewTransition} />
          </NextTopicCard>
        )}
      </section>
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
    </>
  );
}
