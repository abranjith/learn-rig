import type { ScenarioStatusValue } from "@learn-rig/contract";
import { Badge, type BadgeTone, Icon, type IconName } from "@learn-rig/ui";
import { challengesCopy } from "../../copy/challenges.js";

const STATUS: Readonly<
  Record<ScenarioStatusValue, { label: string; tone: BadgeTone; icon: IconName }>
> = {
  new: { label: challengesCopy.new, tone: "neutral", icon: "dot" },
  in_progress: { label: challengesCopy.inProgress, tone: "info", icon: "info" },
  grading: { label: challengesCopy.checkingYourAnswer, tone: "accent", icon: "loading" },
  passed: { label: challengesCopy.passed, tone: "success", icon: "success" },
  not_passed: { label: challengesCopy.notPassedYet, tone: "warning", icon: "warning" },
};

/** A scenario's status as an icon and a word; the tone only reinforces it. */
export function ScenarioStatusBadge({ status }: { status: ScenarioStatusValue }) {
  const { label, tone, icon } = STATUS[status];
  return (
    <Badge tone={tone} data-status={status}>
      <Icon name={icon} size="sm" />
      {label}
    </Badge>
  );
}
