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
  const curriculum = rig.hasPendingChangeSet ? "changes pending" : rig.curriculumStatus;
  return (
    <AccentScope accent={rig.accent}>
      <Card data-testid="rig-card" className="h-full">
        <CardHeader>
          <CardTitle>
            <Link className="underline-offset-4 hover:underline" to={`/rigs/${rig.uuid}`}>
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
          {rig.availability !== "available" ? (
            <Badge tone={tones[rig.availability]}>{rig.availability}</Badge>
          ) : curriculum && curriculum !== "approved" ? (
            <Badge tone="yellow">{curriculum}</Badge>
          ) : null}
          {rig.availability !== "available" && curriculum && curriculum !== "approved" && (
            <Text size="sm">{curriculum}</Text>
          )}
          {added && (
            <Text size="sm" role="status">
              Added
            </Text>
          )}
          {counts && (
            <Text size="sm">
              {counts.tracks} tracks · {counts.nodes} nodes · {counts.layers} layers
            </Text>
          )}
        </CardContent>
      </Card>
    </AccentScope>
  );
}
