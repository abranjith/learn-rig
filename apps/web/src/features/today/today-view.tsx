import type { ProgressSummary, ReviewRun } from "@learn-rig/contract";
import { Button, Heading, Skeleton, StreakBadge, Text, XpCounter } from "@learn-rig/ui";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useStartReviewRun, useToday } from "../../api/queries.js";
import {
  courseDue,
  dueCount,
  reviewCopy,
  reviewEstimate,
  unavailableCards,
} from "../../copy/review.js";
import * as paths from "../../routes/paths.js";
import { useGameChrome } from "../game/use-game-chrome.js";

import { ErrorView } from "../shell/error-view.js";
import { ReviewSession } from "./review-session.js";

export function ProgressLine({ summary }: { summary: ProgressSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {summary.streak.covered[0] && (
        <Text>
          {reviewCopy.streakSaved}{" "}
          {new Date(summary.streak.covered[0]).toLocaleDateString("en", {
            weekday: "long",
            timeZone: "UTC",
          })}
          .
        </Text>
      )}
      <Text as="span">
        {reviewCopy.level} {summary.level}
      </Text>
      <XpCounter value={summary.xp} />
      <StreakBadge
        days={summary.streak.days}
        freezes={summary.streak.freezes.held}
        maxFreezes={summary.streak.freezes.max}
        atRisk={summary.streak.atRisk}
      />
    </div>
  );
}

/**
 * Review: what is due across courses and a Start review button. `?start=1` (Home's Start
 * review) starts one run on arrival when cards are due, then leaves the URL.
 */
export function TodayView() {
  const query = useToday();
  const start = useStartReviewRun();
  const game = useGameChrome();
  const [run, setRun] = useState<ReviewRun>();
  const [params, setParams] = useSearchParams();
  const autoStarted = useRef(false);
  const wantsStart = params.get("start") === "1";
  const dueTotal = query.data?.due.total;
  const { mutate } = start;
  useEffect(() => {
    if (!wantsStart || dueTotal === undefined || autoStarted.current) return;
    autoStarted.current = true;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("start");
        return next;
      },
      { replace: true },
    );
    if (dueTotal > 0) mutate({}, { onSuccess: setRun });
  }, [wantsStart, dueTotal, mutate, setParams]);
  if (run)
    return (
      <ReviewSession
        run={run}
        onDone={() => {
          setRun(undefined);
          start.reset();
          void query.refetch();
        }}
      />
    );
  if (query.isPending) return <Skeleton className="h-60" aria-label={reviewCopy.loadingReview} />;
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  const { run: estimate, due, summary, unavailable } = query.data;
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="today-heading">
        <Heading id="today-heading" level={1}>
          {reviewCopy.review}
        </Heading>
        {game && <ProgressLine summary={summary} />}
      </section>
      <section className="space-y-3" aria-labelledby="review-due-heading">
        <Heading id="review-due-heading" level={2}>
          {reviewCopy.reviewCards}
        </Heading>
        {due.total === 0 ? (
          <Text>{reviewCopy.empty}</Text>
        ) : (
          <>
            <Text>{dueCount(due.total, due.newFlashcards)}</Text>
            <ul className="space-y-1">
              {due.byRig.map((rig) => (
                <li key={rig.rigUuid}>
                  <Link className="underline" to={paths.course(rig.rigUuid)}>
                    {rig.title}
                  </Link>
                  <Text as="span" tone="muted">
                    {" "}
                    · {courseDue(rig.due, rig.newFlashcards)}
                  </Text>
                </li>
              ))}
            </ul>
            <Text>{reviewEstimate(estimate.minutes, estimate.cards)}</Text>
            <Button
              disabled={start.isPending}
              onClick={() => start.mutate({}, { onSuccess: setRun })}
            >
              {reviewCopy.startReview}
            </Button>
            {start.error && <ErrorView error={start.error} />}
          </>
        )}
        {unavailable > 0 && <Text tone="muted">{unavailableCards(unavailable)}</Text>}
      </section>
    </div>
  );
}
