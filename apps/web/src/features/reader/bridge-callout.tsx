import type { LayerResponse } from "@learn-rig/contract";
import { Badge, Bridge, SourcePopover, Text } from "@learn-rig/ui";
import { lessonCopy, sourceLabels, sourcesFor } from "../../copy/lesson.js";
import type { AvailableRig } from "../course/types.js";
import { stepSources } from "./lesson-model.js";
import type { ReportTarget } from "./report-issue.js";

/** The active comparison, with each row's sources and report button; a hint without one. */
export function BridgeCallout({
  bridge,
  rig,
  sources,
  onShowAllSources,
  onReport,
  reported = [],
}: {
  bridge: LayerResponse["bridge"];
  rig: AvailableRig;
  sources: LayerResponse["sources"];
  onShowAllSources?: () => void;
  onReport?: (report: ReportTarget) => void;
  reported?: readonly string[];
}) {
  if (!bridge) return <Text tone="muted">{lessonCopy.chooseComparison}</Text>;
  const declaration = rig.manifest.bridges.find(({ id }) => id === bridge.id);
  const rows = bridge.mappings.flatMap(({ rows }) => rows);
  return (
    <div>
      <Bridge
        bridgeLabel={declaration?.label ?? declaration?.familiar ?? lessonCopy.comparison}
        conceptLabel={rig.title}
        showReportLabel
        rows={rows.map((row, index) => ({
          id: row.id ?? `mapping-${index}`,
          familiar: row.from ?? "—",
          concept: (
            <>
              {row.to ?? "—"}
              {row.note && (
                <Text tone="muted" size="sm">
                  {row.note}
                </Text>
              )}
              {row.id && reported.includes(row.id) && (
                <Badge tone="warning">{lessonCopy.reported}</Badge>
              )}
            </>
          ),
          citations: row.cite.length ? (
            <SourcePopover
              stepNumber={index + 1}
              sources={stepSources(row.cite, sources)}
              labels={{
                ...sourceLabels,
                sourcesForStep: () => sourcesFor(row.from ?? lessonCopy.comparison),
              }}
              onShowAll={onShowAllSources}
            />
          ) : undefined,
          reportable: Boolean(row.id),
        }))}
        {...(bridge.id && bridge.contentHash && onReport && rows.some(({ id }) => id)
          ? {
              onReportIssue: (blockId: string) => {
                if (!bridge.id || !bridge.contentHash) return;
                const row = rows.find(({ id }) => id === blockId);
                if (row)
                  onReport({
                    target: { type: "bridge_row", bridgeId: bridge.id, blockId },
                    contentHash: bridge.contentHash,
                    subject: row.from ?? lessonCopy.comparison,
                    trigger:
                      document.activeElement instanceof HTMLElement ? document.activeElement : null,
                  });
              },
            }
          : {})}
        falseFriends={bridge.falseFriends.map(({ text }) => ({ note: text }))}
        whereItBreaks={bridge.breaks.map(({ text }) => text).join(" ") || lessonCopy.notStated}
      />
    </div>
  );
}
