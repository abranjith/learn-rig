import type { DrawnQuestion, QuestionDraw } from "@learn-rig/contract";
import { useQueryClient } from "@tanstack/react-query";
import { questionsKey } from "../../api/queries.js";
import { ReportIssue, type ReportTarget } from "../reader/report-issue.js";

/** The flag target of a drawn question: its layer, or its bridge for a bridge question. */
export function questionReportTarget(
  item: DrawnQuestion,
  level: number,
  trigger: HTMLElement | null,
): ReportTarget {
  return {
    target:
      item.bridgeId === null
        ? { type: "question", level, itemId: item.itemId }
        : { type: "bridge_question", bridgeId: item.bridgeId, itemId: item.itemId },
    contentHash: item.contentHash,
    subject: item.prompt,
    trigger,
  };
}

/** Reports a follow-up question; on success the question turns to Reported in place. */
export function QuestionReport({
  rig,
  node,
  level,
  itemId,
  report,
  onClose,
}: {
  rig: string;
  node: string;
  level: string;
  itemId: string;
  report: ReportTarget;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const key = questionsKey(rig, node, level);
  return (
    <ReportIssue
      rig={rig}
      node={node}
      report={report}
      onClose={onClose}
      onReload={() => client.invalidateQueries({ queryKey: key })}
      onRecorded={() => {
        client.setQueryData<QuestionDraw>(
          key,
          (draw) =>
            draw && {
              ...draw,
              items: draw.items.map((item) =>
                item.itemId === itemId ? { ...item, status: "flagged" as const } : item,
              ),
            },
        );
        void client.invalidateQueries({ queryKey: ["today"] });
      }}
    />
  );
}
