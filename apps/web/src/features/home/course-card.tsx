import type { Profile, RigSummary } from "@learn-rig/contract";
import { AccentScope, Badge, type BadgeTone, Card, Progress, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { homeCopy } from "../../copy/home.js";
import * as paths from "../../routes/paths.js";
import { RemoveRigDialog } from "../library/remove-rig-dialog.js";
import { type CourseTint, courseProgress } from "./models.js";
import { tintHeader } from "./tint.js";

const tones: Record<Exclude<RigSummary["availability"], "available">, BadgeTone> = {
  invalid: "danger",
  incompatible: "warning",
  missing: "warning",
  unregistered: "neutral",
};

/** One course: a tinted header, then progress, or its one availability chip. */
export function CourseCard({
  rig,
  progress,
  tint,
  added,
}: {
  rig: RigSummary;
  progress: Profile["rigs"][number] | undefined;
  tint: CourseTint;
  added: boolean;
}) {
  const read = progress ? courseProgress(progress) : undefined;
  const card = (
    <Card
      data-testid="rig-card"
      className="h-full gap-0 overflow-hidden border border-border py-0 sm:py-0 lg:py-0 motion-base transition-transform motion-safe:hover:-translate-y-0.5 calm:hover:translate-y-0"
    >
      <div className={`flex items-start justify-between gap-2 px-5 py-4 ${tintHeader(tint)}`}>
        <div className="min-w-0 space-y-1">
          <h3 className="font-display text-lg font-bold">
            <Link className="underline-offset-4 hover:underline" to={paths.course(rig.uuid)}>
              {rig.title}
            </Link>
          </h3>
          {rig.counts && <Text size="sm">{homeCopy.chapters(rig.counts.tracks)}</Text>}
        </div>
        {rig.discoveredVia === "registered" && <RemoveRigDialog rig={rig} />}
      </div>
      <div className="space-y-2 px-5 py-4">
        {rig.availability !== "available" ? (
          <Badge tone={tones[rig.availability]}>{homeCopy.availability[rig.availability]}</Badge>
        ) : read && read.read > 0 ? (
          <>
            <Progress
              value={read.read}
              max={Math.max(1, read.total)}
              aria-label={homeCopy.topicsRead(read.read, read.total)}
            />
            <Text size="sm" tone="muted">
              {homeCopy.topicsRead(read.read, read.total)}
            </Text>
          </>
        ) : (
          <Text size="sm" tone="muted">
            {homeCopy.notStarted}
          </Text>
        )}
        {(rig.hasPendingChangeSet || rig.curriculumStatus === "proposed") && (
          <Text size="sm">{homeCopy.planReady}</Text>
        )}
        {added && (
          <Text size="sm" role="status">
            {homeCopy.added}
          </Text>
        )}
      </div>
    </Card>
  );
  return tint.kind === "accent" ? <AccentScope accent={tint.accent}>{card}</AccentScope> : card;
}
