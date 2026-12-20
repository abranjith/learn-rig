import type { LayerResponse } from "@learn-rig/contract";
import { Badge, Bridge, CitationMarker, Text } from "@learn-rig/ui";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { lessonCopy } from "../../copy/lesson.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import type { ReportTarget } from "./report-issue.js";

export function BridgeCallout({
  bridge,
  rig,
  current,
  onCite,
  onReport,
  reported = [],
}: {
  bridge: LayerResponse["bridge"];
  rig: AvailableRig;
  current: boolean;
  onCite: (ids: readonly string[]) => void;
  onReport?: (report: ReportTarget) => void;
  reported?: readonly string[];
}) {
  const { hash } = useLocation();
  const anchor = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reposition if a selected bridge replaces the placeholder.
  useEffect(() => {
    if (current && hash === "#bridge")
      anchor.current?.scrollIntoView({ behavior: "auto", block: "start" });
  }, [current, hash, bridge?.id]);
  if (!bridge) {
    return current && hash === "#bridge" ? (
      <div ref={anchor} id="bridge">
        <Text>
          {rig.manifest.bridges.length ? lessonCopy.chooseComparison : lessonCopy.noComparison}
        </Text>
      </div>
    ) : null;
  }
  const declaration = rig.manifest.bridges.find(({ id }) => id === bridge.id);
  const rows = bridge.mappings.flatMap(({ rows }) => rows);
  return (
    <div ref={anchor} id={current ? "bridge" : undefined}>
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
            <CitationMarker index={index + 1} sourceIds={row.cite} onActivate={onCite} />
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
