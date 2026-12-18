import type { ProgressSummary, ReviewRun } from "@learn-rig/contract";
import { Button, Heading, QuestList, Skeleton, StreakBadge, Text, XpCounter } from "@learn-rig/ui";
import { useState } from "react";
import { Link } from "react-router";
import { useStartReviewRun, useToday } from "../../api/queries.js";
import { questTitle } from "../game/quest-titles.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { readerPath } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";
import { ReviewSession } from "./review-session.js";

export function ProgressLine({ summary }: { summary: ProgressSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {summary.streak.covered[0] && (
        <Text>
          A streak freeze saved your streak on{" "}
          {new Date(summary.streak.covered[0]).toLocaleDateString("en", {
            weekday: "long",
            timeZone: "UTC",
          })}
          .
        </Text>
      )}
      <Text as="span">Level {summary.level}</Text>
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
  if (query.isPending) return <Skeleton className="h-60" aria-label="Loading Today" />;
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  const { run: estimate, due, summary, suggestions, unavailable } = query.data;
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="today-heading">
        <Heading id="today-heading" level={1}>
          Today
        </Heading>
        {game && (
          <>
            <ProgressLine summary={summary} />
            {query.data.quests.length > 0 && (
              <QuestList
                quests={query.data.quests.map((q) => ({ ...q, id: q.key, title: questTitle(q) }))}
              />
            )}
          </>
        )}
      </section>
      <section className="space-y-3" aria-labelledby="review-due-heading">
        <Heading id="review-due-heading" level={2}>
          Review
        </Heading>
        {due.total === 0 ? (
          <Text>Nothing to review. Read a layer and answer its questions to fill your queue.</Text>
        ) : (
          <>
            <Text>
              {due.total} {due.total === 1 ? "card" : "cards"} due
              {due.newFlashcards > 0 && `, including ${due.newFlashcards} new`}
            </Text>
            <ul className="space-y-1">
              {due.byRig.map((rig) => (
                <li key={rig.rigUuid}>
                  <Link className="underline" to={`/rigs/${encodeURIComponent(rig.rigUuid)}`}>
                    {rig.title}
                  </Link>
                  <Text as="span" tone="muted">
                    {" "}
                    · {rig.due} due{rig.newFlashcards > 0 && ` · ${rig.newFlashcards} new`}
                  </Text>
                </li>
              ))}
            </ul>
            <Text>
              About {estimate.minutes} min · {estimate.cards}{" "}
              {estimate.cards === 1 ? "card" : "cards"}
            </Text>
            <Button
              disabled={start.isPending}
              onClick={() => start.mutate({}, { onSuccess: setRun })}
            >
              Start review
            </Button>
            {start.error && <ErrorView error={start.error} />}
          </>
        )}
        {unavailable > 0 && (
          <Text tone="muted">
            {unavailable} due {unavailable === 1 ? "card is" : "cards are"} waiting for a rig that
            is unavailable. They come back when the rig does.
          </Text>
        )}
      </section>
      {suggestions.length > 0 && (
        <section className="space-y-3" aria-labelledby="suggestions-heading">
          <Heading id="suggestions-heading" level={2}>
            Read next
          </Heading>
          <ul className="space-y-1">
            {suggestions.map((suggestion) => (
              <li key={`${suggestion.rigUuid}:${suggestion.nodeId}`}>
                <Link
                  className="underline"
                  to={readerPath(suggestion.rigUuid, suggestion.nodeId, suggestion.level)}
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
