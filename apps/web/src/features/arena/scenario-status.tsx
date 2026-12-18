import type { ScenarioStatusValue } from "@learn-rig/contract";
import { Badge, type BadgeTone, Icon, type IconName } from "@learn-rig/ui";

const STATUS: Readonly<
  Record<ScenarioStatusValue, { label: string; tone: BadgeTone; icon: IconName }>
> = {
  new: { label: "New", tone: "neutral", icon: "dot" },
  in_progress: { label: "In progress", tone: "info", icon: "info" },
  grading: { label: "Grading…", tone: "accent", icon: "loading" },
  passed: { label: "Passed", tone: "success", icon: "success" },
  not_passed: { label: "Not passed", tone: "warning", icon: "warning" },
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
