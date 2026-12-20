import type { RigSummary } from "@learn-rig/contract";
import {
  AccentScope,
  Badge,
  type BadgeTone,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  Text,
} from "@learn-rig/ui";
import { Link } from "react-router";
import { homeCopy } from "../../copy/home.js";
import * as paths from "../../routes/paths.js";
import { RemoveRigDialog } from "./remove-rig-dialog.js";

const tones: Record<RigSummary["availability"], BadgeTone> = {
  available: "success",
  invalid: "danger",
  incompatible: "warning",
  missing: "warning",
  unregistered: "neutral",
};

export function RigCard({ rig, added }: { rig: RigSummary; added: boolean }) {
  const { counts } = rig;

  return (
    <AccentScope accent={rig.accent}>
      <Card data-testid="rig-card" className="h-full">
        <CardHeader>
          <CardTitle>
            <Link className="underline-offset-4 hover:underline" to={paths.course(rig.uuid)}>
              {rig.title}
            </Link>
          </CardTitle>
          <Text size="sm">{rig.id}</Text>
          {rig.discoveredVia === "registered" && (
            <CardAction>
              <RemoveRigDialog rig={rig} />
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {rig.availability !== "available" && (
            <Badge tone={tones[rig.availability]}>{homeCopy.availability[rig.availability]}</Badge>
          )}
          {(rig.hasPendingChangeSet || rig.curriculumStatus === "proposed") && (
            <Text size="sm">{homeCopy.outline}</Text>
          )}
          {added && (
            <Text size="sm" role="status">
              {homeCopy.added}
            </Text>
          )}
          {counts && (
            <Text size="sm">{homeCopy.counts(counts.tracks, counts.nodes, counts.layers)}</Text>
          )}
        </CardContent>
      </Card>
    </AccentScope>
  );
}
