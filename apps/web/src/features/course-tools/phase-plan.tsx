import { Badge, type BadgeTone, Heading, Progress, Text } from "@learn-rig/ui";
import { courseCopy, partProgress, phaseState } from "../../copy/course.js";
import type { AvailableRig } from "../course/types.js";

const tones: Record<AvailableRig["phases"][number]["state"], BadgeTone> = {
  done: "success",
  partial: "info",
  pending: "neutral",
  waiting: "warning",
  unsupported: "neutral",
};

export function PhasePlan({ phases }: { phases: AvailableRig["phases"] }) {
  if (!phases.length) return null;
  return (
    <section className="space-y-3">
      <Heading level={2}>{courseCopy.nextPart}</Heading>
      <ul className="space-y-3">
        {phases.map((phase) => (
          <li key={phase.id} className="space-y-2 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Heading level={3}>{phase.title}</Heading>
              <Badge tone={tones[phase.state]}>{phaseState[phase.state]}</Badge>
            </div>
            <Text size="sm">{partProgress(phase.done, phase.total)}</Text>
            <Progress
              aria-label={phase.title}
              value={phase.total ? (100 * phase.done) / phase.total : 0}
            />
            {phase.reason && <Text tone="muted">{phase.reason}</Text>}
          </li>
        ))}
      </ul>
    </section>
  );
}
