import type { RatingResult, ReviewRun, RunSummary as Summary } from "@learn-rig/contract";
import { Button, ComboMeter, Heading, Progress, Text } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useFinishRun, useRate } from "../../api/queries.js";
import { cardNumber, cardsDone, reviewCopy, reviewTitle } from "../../copy/review.js";
import { useLevelUpHold } from "../game/level-up-hold.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { ErrorView } from "../shell/error-view.js";
import { ReviewCard } from "./review-card.js";
import { RunSummary } from "./run-summary.js";

/**
 * One review run: a card at a time, then Finish and the summary. Leaving early keeps the
 * ratings already given; the run stays unfinished and earns no run XP.
 */
export function ReviewSession({ run, onDone }: { run: ReviewRun; onDone: () => void }) {
  const game = useGameChrome();
  const [meter, setMeter] = useState({ combo: 1, hits: 0 });
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<RatingResult>();
  const [notice, setNotice] = useState<string>();
  const [summary, setSummary] = useState<Summary>();
  useLevelUpHold(!summary);
  const rate = useRate(run.runId);
  const finish = useFinishRun();
  const total = run.cards.length;
  const card = run.cards[index];
  const position = card ? index : total;
  useEffect(() => {
    // Each new card (and the Finish step) moves focus to the heading.
    if (!summary && position >= 0) document.getElementById("review-heading")?.focus();
  }, [position, summary]);

  function next() {
    setResult(undefined);
    setIndex((current) => current + 1);
  }
  function submit(body: { choice: string[] } | { rating: 1 | 2 | 3 | 4 }) {
    if (!card) return;
    setNotice(undefined);
    rate.mutate(
      { rigUuid: card.rigUuid, itemId: card.itemId, ...body },
      {
        onSuccess(rated) {
          setMeter(rated);
          if (card.kind === "flashcard") next();
          else setResult(rated);
        },
        onError(error) {
          if (error instanceof ApiError && error.status === 409) {
            setNotice(describeApiError(error));
            next();
          }
        },
      },
    );
  }

  if (summary) return <RunSummary summary={summary} onDone={onDone} />;
  return (
    <section className="space-y-5" aria-labelledby="review-heading">
      <Heading id="review-heading" level={2} tabIndex={-1}>
        {card ? reviewTitle(card.nodeTitle) : reviewCopy.reviewComplete}
      </Heading>
      <div className="space-y-2">
        <Text tone="muted" aria-live="polite">
          {card ? cardNumber(index + 1, total) : cardsDone(total)}
        </Text>
        <Progress value={index} max={total} aria-label={reviewCopy.reviewProgress} />
      </div>
      {game && <ComboMeter multiplier={meter.combo} hits={meter.hits} />}
      {notice && <Text role="status">{notice}</Text>}
      {card ? (
        <>
          <Text size="sm" tone="muted">
            {card.rigTitle}
          </Text>
          <ReviewCard
            key={`${card.rigUuid}:${card.itemId}`}
            card={card}
            result={result}
            pending={rate.isPending}
            onAnswer={(choice) => submit({ choice })}
            onRate={(rating) => submit({ rating })}
            onNext={next}
            onReported={next}
          />
          {rate.error && !(rate.error instanceof ApiError && rate.error.status === 409) && (
            <ErrorView error={rate.error} />
          )}
        </>
      ) : (
        <div className="space-y-2">
          <Button
            disabled={finish.isPending}
            onClick={() => finish.mutate(run.runId, { onSuccess: setSummary })}
          >
            {reviewCopy.finish}
          </Button>
          {finish.error && <ErrorView error={finish.error} />}
        </div>
      )}
      {card && (
        <Button variant="ghost" onClick={onDone}>
          {reviewCopy.leaveReview}
        </Button>
      )}
    </section>
  );
}
