import type { DrawnQuestion } from "@learn-rig/contract";
import { Button, FollowUpQuestion, Heading, Icon, Skeleton, Text } from "@learn-rig/ui";
import { useState } from "react";
import { Link } from "react-router";
import { describeApiError } from "../../api/errors.js";
import { useAnswer, useQuestions, useResetQuestions } from "../../api/queries.js";
import {
  answered,
  bestScore,
  practiceHint,
  questionReport,
  scoreOf,
  terms,
} from "../../copy/index.js";
import { practiceCopy } from "../../copy/practice.js";
import * as paths from "../../routes/paths.js";
import type { AvailableRig } from "../course/types.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import type { ReportTarget } from "../reader/report-issue.js";

import { ErrorView } from "../shell/error-view.js";
import { GenerateQuestions } from "./generate-questions.js";
import { QuestionReport, questionReportTarget } from "./question-report.js";

interface Earned {
  xpAwarded: number;
  practice: boolean;
}

function statusOf(item: DrawnQuestion) {
  if (item.status === "flagged") return "flagged" as const;
  if (item.status === "unanswered" || !item.last) return "unanswered" as const;
  return item.last.correct ? ("correct" as const) : ("incorrect" as const);
}

/** The follow-up questions after a layer: the hand-off's question slot (FEAT-010). */
export function FollowUps({
  id,
  rig,
  node,
  level,
  levelNumber,
}: {
  /** The section's anchor, for the lesson stepper. */
  id?: string | undefined;
  rig: AvailableRig;
  node: string;
  level: string;
  levelNumber: number;
}) {
  const query = useQuestions(rig.uuid, node, level);
  const answer = useAnswer(rig.uuid, node, level);
  const reset = useResetQuestions(rig.uuid, node, level);
  const game = useGameChrome();
  const [earned, setEarned] = useState<Readonly<Record<string, Earned>>>({});
  const [failed, setFailed] = useState<{ itemId: string; error: unknown }>();
  const [report, setReport] = useState<{ itemId: string; target: ReportTarget }>();

  if (query.isPending)
    return <Skeleton className="h-40" aria-label={practiceCopy.loadingQuestions} />;
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  const draw = query.data;
  return (
    <section id={id} className="scroll-mt-20 space-y-4" aria-labelledby={`questions-${level}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Heading id={`questions-${level}`} level={2}>
          {practiceCopy.checkYourself}
        </Heading>
        {draw.poolSize > 0 && (
          <Text tone="muted">{answered(draw.answeredCount, draw.poolSize)}</Text>
        )}
      </div>
      {draw.poolSize === 0 && <Text>{practiceCopy.noQuestions}</Text>}
      {draw.items.map((item) => {
        const status = statusOf(item);
        const result = earned[item.itemId];
        return (
          <div key={item.itemId} className="space-y-2">
            <FollowUpQuestion
              labels={{ reportIssue: questionReport }}
              id={`question-${item.itemId}`}
              prompt={item.prompt}
              options={item.options.map(({ id, text }) => ({ id, content: text }))}
              multiple={item.multiple}
              status={status}
              {...(item.last
                ? {
                    selected: item.last.choice,
                    correctIds: item.last.correctIds,
                    explanation: item.last.explanation,
                  }
                : {})}
              {...(result && game
                ? { xpAwarded: result.xpAwarded, practice: result.practice }
                : {})}
              onSubmit={(choice) => {
                setFailed(undefined);
                answer.mutate(
                  { itemId: item.itemId, choice: [...choice] },
                  {
                    onSuccess: ({ xpAwarded, practice }) =>
                      setEarned((current) => ({
                        ...current,
                        [item.itemId]: { xpAwarded, practice },
                      })),
                    onError: (error) => setFailed({ itemId: item.itemId, error }),
                  },
                );
              }}
              {...(status === "flagged"
                ? {}
                : {
                    onReportIssue: () =>
                      setReport({
                        itemId: item.itemId,
                        target: questionReportTarget(
                          item,
                          levelNumber,
                          document.activeElement as HTMLElement | null,
                        ),
                      }),
                  })}
            />
            {failed?.itemId === item.itemId && (
              <Text role="alert">{describeApiError(failed.error)}</Text>
            )}
          </div>
        );
      })}
      {draw.replayable && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" asChild>
            <Link to={paths.replay(rig.uuid, node, Number(level.slice(1)))}>
              <Icon name={game ? "trophy" : "reset"} size="sm" />
              {game ? terms.beatYourBest : terms.practiseAgain}
            </Link>
          </Button>
          {game && draw.personalBest && (
            <Text tone="muted">
              {bestScore(scoreOf(draw.personalBest.correct, draw.personalBest.total))}
            </Text>
          )}
        </div>
      )}
      {draw.answeredCount > 0 && (
        <div className="space-y-1">
          <Button
            variant="outline"
            disabled={reset.isPending}
            onClick={() =>
              reset.mutate(undefined, {
                onSuccess: () => {
                  setEarned({});
                  setFailed(undefined);
                },
              })
            }
          >
            {practiceCopy.resetQuestions}
          </Button>
          <Text tone="muted">
            {practiceCopy.resetHint}
            {game && practiceHint}
          </Text>
        </div>
      )}
      {reset.error && <ErrorView error={reset.error} />}
      {draw.unansweredCount === 0 && <GenerateQuestions rig={rig} node={node} level={level} />}
      {report && (
        <QuestionReport
          rig={rig.uuid}
          node={node}
          level={level}
          itemId={report.itemId}
          report={report.target}
          onClose={() => setReport(undefined)}
        />
      )}
    </section>
  );
}
