import type { BuildSummary } from "@learn-rig/contract";
import {
  BuildStatus,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
  Switch,
  Text,
} from "@learn-rig/ui";
import { type ReactNode, useId, useState } from "react";
import { Link } from "react-router";
import {
  isBuildActive,
  useCancelJob,
  useCourseBuild,
  useDismissBuild,
  usePauseAfterPart,
  useStartBuild,
} from "../../api/queries.js";
import { buildCopy } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { ErrorView } from "../shell/error-view.js";
import {
  hasBuildPanel,
  progressText,
  reasonText,
  timeLeftText,
  unwrittenProblems,
} from "./describe.js";
import { useBuildNotifications } from "./notifications.js";
import { NowLine } from "./now-line.js";

const labels = { state: buildCopy.state };

function Setting({
  label,
  hint,
  ...props
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-center gap-3">
        <Switch id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
        <Label htmlFor={id}>{label}</Label>
      </div>
      {hint && (
        <Text id={`${id}-hint`} role="alert" size="sm" tone="muted" className="mt-1">
          {hint}
        </Text>
      )}
    </div>
  );
}

function NotificationSetting() {
  const { supported, on, blocked, change } = useBuildNotifications();
  if (!supported) return null;
  return (
    <Setting
      label={buildCopy.notify}
      checked={on}
      onCheckedChange={(next) => void change(next)}
      hint={blocked && buildCopy.notificationsBlocked}
    />
  );
}

function StopBuilding({ stop, pending }: { stop: () => void; pending: boolean }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={pending}>
          {buildCopy.stop}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{buildCopy.stopTitle}</DialogTitle>
          <DialogDescription>{buildCopy.stopBody}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{buildCopy.keepBuilding}</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button onClick={stop}>{buildCopy.stop}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The newest build of a course: how it is doing, and what the learner can do about it. */
export function BuildPanel({
  course,
  build: given,
  quiet = false,
  onPlanPage = false,
}: {
  course: string;
  /** The build to show. Without it, the course's newest, unless the learner has hidden it. */
  build?: BuildSummary | undefined;
  /** Leaves the page's ink button to something else. */
  quiet?: boolean;
  /** The plan page has its own button, switch and limit to continue with. */
  onPlanPage?: boolean;
}) {
  const newest = useCourseBuild(course);
  const build = given ?? newest.build;
  if (!hasBuildPanel(build)) return null;
  if (!given && build.state === "paused" && build.dismissed) return null;
  return (
    <LoadedPanel
      key={build.id}
      build={build}
      maxTotalUsd={newest.args.maxTotalUsd}
      quiet={quiet}
      onTaskPage={given !== undefined && !onPlanPage}
      onPlanPage={onPlanPage}
    />
  );
}

function LoadedPanel({
  build,
  maxTotalUsd,
  quiet,
  onTaskPage,
  onPlanPage,
}: {
  build: BuildSummary;
  maxTotalUsd: number | undefined;
  quiet: boolean;
  onTaskPage: boolean;
  onPlanPage: boolean;
}) {
  const { id, rig, state, progress } = build;
  const start = useStartBuild();
  const stop = useCancelJob();
  const pause = usePauseAfterPart();
  const hide = useDismissBuild();
  const [forContinue, setForContinue] = useState<boolean>();
  const active = isBuildActive(build);
  const pauseAfterPart = active
    ? pause.isPending
      ? pause.variables.enabled
      : build.pauseAfterPart
    : (forContinue ?? build.pauseAfterPart);
  const inTerminal = active && build.origin === "cli";
  const error = start.error ?? stop.error ?? pause.error ?? hide.error;
  // Everything is written but for the gaps, so there is no part left to pause after.
  const hasSwitch = active || (state !== "finished" && !onPlanPage);
  const reason = reasonText(build);
  return (
    <div className="space-y-3">
      <BuildStatus
        state={state}
        labels={labels}
        heading={buildCopy.heading[state]}
        progress={progress && state !== "finished" ? progressText(progress) : undefined}
        now={state === "running" && progress ? <NowLine now={progress.now} /> : undefined}
        timeLeft={progress && timeLeftText(progress)}
        hint={
          (reason || inTerminal) && (
            <>
              {reason}
              {inTerminal && (
                <span className="block text-sm text-fg-muted">{buildCopy.terminal}</span>
              )}
            </>
          )
        }
        problems={
          progress && !active && state !== "paused" ? unwrittenProblems(progress) : undefined
        }
        controls={
          hasSwitch && (
            <>
              <Setting
                label={buildCopy.pauseAfterPart}
                checked={pauseAfterPart}
                disabled={pause.isPending}
                onCheckedChange={(enabled) => {
                  if (active) pause.mutate({ id, enabled });
                  else setForContinue(enabled);
                }}
              />
              {active && <NotificationSetting />}
            </>
          )
        }
        actions={
          <>
            {!active && !onPlanPage && (
              <Button
                variant={quiet ? "outline" : "primary"}
                disabled={start.isPending || start.isSuccess}
                onClick={() =>
                  start.mutate({
                    rig,
                    args: {
                      pauseAfterPart,
                      ...(maxTotalUsd === undefined ? {} : { maxTotalUsd }),
                    },
                  })
                }
              >
                {state === "finished" ? buildCopy.tryAgain : buildCopy.continue}
              </Button>
            )}
            {active && build.origin === "shell" && (
              <StopBuilding
                pending={stop.isPending || stop.isSuccess}
                stop={() => stop.mutate(id)}
              />
            )}
            {state === "paused" && !build.dismissed && !onPlanPage && (
              <Button
                variant="outline"
                disabled={hide.isPending}
                onClick={() => hide.mutate({ id })}
              >
                {buildCopy.hide}
              </Button>
            )}
            {!onTaskPage && (
              <Button asChild variant="ghost">
                <Link to={paths.activityTask(id)}>{buildCopy.openTask}</Link>
              </Button>
            )}
          </>
        }
      />
      {error && <ErrorView error={error} />}
    </div>
  );
}
