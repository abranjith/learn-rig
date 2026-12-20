import type { ProgressSummary, ReviewRun } from "@learn-rig/contract";
import { Button, Heading, QuestList, Skeleton, StreakBadge, Text, XpCounter } from "@learn-rig/ui";
import { useState } from "react";
import { Link } from "react-router";
import { useStartReviewRun, useToday } from "../../api/queries.js";
import {
  courseDue,
  dueCount,
  reviewCopy,
  reviewEstimate,
  unavailableCards,
} from "../../copy/review.js";
import * as paths from "../../routes/paths.js";
import { questTitle } from "../game/quest-titles.js";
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

/** Today: what is due across rigs, a Start review button and what to read next. */
export function TodayView() {
  const query = useToday();
  const start = useStartReviewRun();
  const game = useGameChrome();
  const [run, setRun] = useState<ReviewRun>();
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
  const { run: estimate, due, summary, suggestions, unavailable } = query.data;
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="today-heading">
        <Heading id="today-heading" level={1}>
          {reviewCopy.review}
        </Heading>
        {game && (
          <>
            <ProgressLine summary={summary} />
            {
              <QuestList
                quests={query.data.quests.map((q) => ({ ...q, id: q.key, title: questTitle(q) }))}
              />
            }
          </>
        )}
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
      {suggestions.length > 0 && (
        <section className="space-y-3" aria-labelledby="suggestions-heading">
          <Heading id="suggestions-heading" level={2}>
            {reviewCopy.readNext}
          </Heading>
          <ul className="space-y-1">
            {suggestions.map((suggestion) => (
              <li key={`${suggestion.rigUuid}:${suggestion.nodeId}`}>
                <Link
                  className="underline"
                  to={paths.lesson(suggestion.rigUuid, suggestion.nodeId, suggestion.level)}
                >
                  {suggestion.nodeTitle}
                </Link>
                <Text as="span" tone="muted">
                  {" "}
                  · {suggestion.rigTitle}
                </Text>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
