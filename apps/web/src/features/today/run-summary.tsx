import type { RunSummary as Summary } from "@learn-rig/contract";
import { Button, Heading, Text } from "@learn-rig/ui";
import { useEffect } from "react";
import { bestCombo, reviewCopy, reviewScores, timeTaken } from "../../copy/review.js";
import { questTitle } from "../game/quest-titles.js";
import { useGameChrome } from "../game/use-game-chrome.js";

/** The end of a review run: cards rated, cards recalled and, outside calm mode, XP earned. */
export function RunSummary({ summary, onDone }: { summary: Summary; onDone: () => void }) {
  const game = useGameChrome();
  useEffect(() => document.getElementById("summary-heading")?.focus(), []);
  return (
    <section className="space-y-4" aria-labelledby="summary-heading">
      <Heading id="summary-heading" level={2} tabIndex={-1}>
        {reviewCopy.reviewFinished}
      </Heading>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        <dt>
          <Text as="span" tone="muted">
            {reviewCopy.cardsRated}
          </Text>
        </dt>
        <dd>{summary.rated}</dd>
        <dt>
          <Text as="span" tone="muted">
            {reviewCopy.recalled}
          </Text>
        </dt>
        <dd>{summary.recalled}</dd>
        <dt>{reviewCopy.timeTaken}</dt>
        <dd>{timeTaken(summary.durationMs)}</dd>
        {game && (
          <>
            <dt>
              <Text as="span" tone="muted">
                {reviewCopy.xpEarned}
              </Text>
            </dt>
            <dd>
              +{summary.xpAwarded} {reviewCopy.xp}
            </dd>
          </>
        )}
      </dl>
      {summary.byRig.map((r) => (
        <Text key={r.rigUuid}>
          {r.rigTitle} · {reviewScores(r.rated, r.recalled)}
        </Text>
      ))}
      {game && (
        <>
          {summary.questsCompleted.map((q) => (
            <Text key={q.key}>
              {reviewCopy.goalComplete} {questTitle(q)} · +{q.xp} {reviewCopy.xp}
            </Text>
          ))}
          <Text>{bestCombo(summary.bestCombo, summary.longestHits)}</Text>
          <Text>
            {reviewCopy.comboBonus}
            {summary.comboBonusXp} {reviewCopy.xp}
          </Text>
        </>
      )}
      <Button onClick={onDone}>{reviewCopy.backToReview}</Button>
    </section>
  );
}
