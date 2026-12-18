import type { RunSummary as Summary } from "@learn-rig/contract";
import { Button, Heading, Text } from "@learn-rig/ui";
import { useEffect } from "react";
import { questTitle } from "../game/quest-titles.js";
import { useGameChrome } from "../game/use-game-chrome.js";

/** The end of a review run: cards rated, cards recalled and, outside calm mode, XP earned. */
export function RunSummary({ summary, onDone }: { summary: Summary; onDone: () => void }) {
  const game = useGameChrome();
  useEffect(() => document.getElementById("summary-heading")?.focus(), []);
  return (
    <section className="space-y-4" aria-labelledby="summary-heading">
      <Heading id="summary-heading" level={2} tabIndex={-1}>
        Review finished
      </Heading>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        <dt>
          <Text as="span" tone="muted">
            Cards rated
          </Text>
        </dt>
        <dd>{summary.rated}</dd>
        <dt>
          <Text as="span" tone="muted">
            Recalled
          </Text>
        </dt>
        <dd>{summary.recalled}</dd>
        <dt>Time taken</dt>
        <dd>
          {summary.durationMs < 60000
            ? "under a minute"
            : `${Math.round(summary.durationMs / 60000)} min`}
        </dd>
        {game && (
          <>
            <dt>
              <Text as="span" tone="muted">
                XP earned
              </Text>
            </dt>
            <dd>+{summary.xpAwarded} XP</dd>
          </>
        )}
      </dl>
      {summary.byRig.map((r) => (
        <Text key={r.rigUuid}>
          {r.rigTitle} · {r.rated} rated · {r.recalled} recalled
        </Text>
      ))}
      {game && (
        <>
          {summary.questsCompleted.map((q) => (
            <Text key={q.key}>
              Quest complete: {questTitle(q)} · +{q.xp} XP
            </Text>
          ))}
          <Text>
            Best combo ×{summary.bestCombo} · {summary.longestHits} in a row
          </Text>
          <Text>Combo bonus +{summary.comboBonusXp} XP</Text>
        </>
      )}
      <Button onClick={onDone}>Back to Today</Button>
    </section>
  );
}
