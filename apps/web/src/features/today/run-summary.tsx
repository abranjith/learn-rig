import type { RunSummary as Summary } from "@learn-rig/contract";
import { Button, Heading, Text, useTheme } from "@learn-rig/ui";
import { useEffect } from "react";

/** The end of a review run: cards rated, cards recalled and, outside calm mode, XP earned. */
export function RunSummary({ summary, onDone }: { summary: Summary; onDone: () => void }) {
  const { calm } = useTheme();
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
        {!calm && (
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
      <Button onClick={onDone}>Back to Today</Button>
    </section>
  );
}
