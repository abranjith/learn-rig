import type { ReviewCard as Card, RatingResult } from "@learn-rig/contract";
import { Button, FollowUpQuestion, Text } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { reviewCopy } from "../../copy/review.js";
import { ReportIssue, type ReportTarget } from "../reader/report-issue.js";

export const RATINGS = [
  { rating: 1, label: reviewCopy.again },
  { rating: 2, label: reviewCopy.hard },
  { rating: 3, label: reviewCopy.good },
  { rating: 4, label: reviewCopy.easy },
] as const;

function reportTarget(card: Extract<Card, { kind: "choice" }>, trigger: HTMLElement | null) {
  return {
    target:
      card.bridgeId === null
        ? { type: "question" as const, level: card.level ?? 0, itemId: card.itemId }
        : { type: "bridge_question" as const, bridgeId: card.bridgeId, itemId: card.itemId },
    contentHash: card.contentHash,
    subject: card.prompt,
    trigger,
  };
}

/**
 * One review card. A choice card is answered and graded by the server; a flashcard is revealed
 * and rated Again, Hard, Good or Easy (keys 1 to 4).
 */
export function ReviewCard({
  card,
  result,
  pending,
  onAnswer,
  onRate,
  onNext,
  onReported,
}: {
  card: Card;
  result: RatingResult | undefined;
  pending: boolean;
  onAnswer: (choice: string[]) => void;
  onRate: (rating: 1 | 2 | 3 | 4) => void;
  onNext: () => void;
  onReported: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const [report, setReport] = useState<ReportTarget>();
  const ratable = card.kind === "flashcard" && revealed && !pending;
  useEffect(() => {
    if (!ratable) return;
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, [contenteditable='true']"))
        return;
      const choice = RATINGS.find(({ rating }) => String(rating) === event.key);
      if (choice) {
        event.preventDefault();
        onRate(choice.rating);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ratable, onRate]);

  if (card.kind === "flashcard") {
    return (
      <div className="space-y-4">
        <Text size="lg">{card.front}</Text>
        {revealed ? (
          <>
            <Text className="whitespace-pre-wrap">{card.back}</Text>
            <fieldset className="space-y-2">
              <legend>
                <Text as="span" tone="muted">
                  {reviewCopy.ratingPrompt}
                </Text>
              </legend>
              <div className="flex flex-wrap gap-2">
                {RATINGS.map(({ rating, label }) => (
                  <Button
                    key={rating}
                    variant={rating === 3 ? "primary" : "outline"}
                    disabled={pending}
                    aria-keyshortcuts={String(rating)}
                    onClick={() => onRate(rating)}
                  >
                    {label} <span aria-hidden="true">({rating})</span>
                  </Button>
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <Button onClick={() => setRevealed(true)}>{reviewCopy.showAnswer}</Button>
        )}
      </div>
    );
  }
  const status = result ? (result.correct ? "correct" : "incorrect") : "unanswered";
  return (
    <div className="space-y-4">
      <FollowUpQuestion
        id={`review-${card.itemId}`}
        prompt={card.prompt}
        options={card.options.map(({ id, text }) => ({ id, content: text }))}
        multiple={card.multiple}
        status={status}
        {...(result
          ? {
              correctIds: result.correctIds ?? [],
              ...(result.explanation === undefined ? {} : { explanation: result.explanation }),
            }
          : {})}
        onSubmit={(choice) => onAnswer([...choice])}
        onReportIssue={() =>
          setReport(reportTarget(card, document.activeElement as HTMLElement | null))
        }
      />
      {result && <Button onClick={onNext}>{reviewCopy.next}</Button>}
      {report && (
        <ReportIssue
          rig={card.rigUuid}
          node={card.nodeId}
          report={report}
          onClose={() => setReport(undefined)}
          onReload={async () => undefined}
          onRecorded={onReported}
        />
      )}
    </div>
  );
}
