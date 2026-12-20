import {
  REPLAY_SIZE_MAX,
  type ReplayAnswerResult,
  type ReplayScore,
  type ReplayStart,
} from "@learn-rig/contract";
import { Button, FollowUpQuestion, Heading, Progress, Skeleton, Text } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import {
  useNode,
  useQuestions,
  useRefreshQuestions,
  useReplayAnswer,
  useStartReplay,
} from "../../api/queries.js";
import {
  bestScore,
  correctScore,
  newBest,
  questionOf,
  replayCount,
  scoreOf,
  sessionLimit,
  terms,
} from "../../copy/index.js";
import { practiceCopy } from "../../copy/practice.js";
import * as paths from "../../routes/paths.js";
import { useGameChrome } from "../game/use-game-chrome.js";

import { ErrorView } from "../shell/error-view.js";

const scoreText = (s: ReplayScore) => scoreOf(s.correct, s.total);
export function ReplayView() {
  const { course: rig = "", topic: node = "", depth } = useParams();
  const level = `L${depth}`;
  return (
    <section className="space-y-5">
      <Replay key={paths.lesson(rig, node, level)} rig={rig} node={node} level={level} />
    </section>
  );
}
function Replay({ rig, node, level }: { rig: string; node: string; level: string }) {
  const game = useGameChrome();
  const detail = useNode(rig, node);
  const questions = useQuestions(rig, node, level);
  const refresh = useRefreshQuestions(rig, node, level);
  const start = useStartReplay(rig, node, level);
  const [expired, setExpired] = useState(false);
  const back = (
    <Link className="inline-block underline" to={paths.lesson(rig, node, level)}>
      {practiceCopy.backToTheLesson}
    </Link>
  );
  if (start.data)
    return (
      <>
        <Session
          key={start.data.replayId}
          session={start.data}
          refresh={refresh}
          restart={() => start.mutate()}
          expire={() => {
            setExpired(true);
            start.reset();
          }}
        />
        {back}
      </>
    );
  if (detail.error || questions.error)
    return (
      <>
        <ErrorView error={detail.error ?? questions.error} />
        {back}
      </>
    );
  if (!detail.data || !questions.data)
    return (
      <>
        <Skeleton className="h-40" />
        {back}
      </>
    );
  const { personalBest: best, poolSize, flaggedCount, replayable } = questions.data;
  return (
    <>
      <Heading level={1}>{terms.replay}</Heading>
      <Text>{replayCount(poolSize - flaggedCount, detail.data.title)}</Text>
      {game && best && (
        <Text>
          {practiceCopy.best} {scoreText(best)}
        </Text>
      )}
      {expired && (
        <Text role="alert">{game ? practiceCopy.practiceExpired : practiceCopy.expired}</Text>
      )}
      {start.error && <ErrorView error={start.error} />}
      <div className="flex flex-wrap items-center gap-4">
        {poolSize - flaggedCount > REPLAY_SIZE_MAX ? (
          <Text>{sessionLimit(REPLAY_SIZE_MAX)}</Text>
        ) : replayable ? (
          <Button
            disabled={start.isPending}
            onClick={() => {
              setExpired(false);
              start.mutate();
            }}
          >
            {practiceCopy.start}
          </Button>
        ) : (
          <Text>{practiceCopy.tooFewQuestions}</Text>
        )}
        {back}
      </div>
    </>
  );
}

function comparison(answer: ReplayAnswerResult, best: ReplayScore | null) {
  switch (answer.result) {
    case "first":
      return practiceCopy.firstScoreRecorded;
    case "matched":
      return practiceCopy.youMatchedYourBest;
    case "new_best":
      return best ? newBest(scoreText(best)) : practiceCopy.newPersonalBest;
    case "below":
      return best ? bestScore(scoreText(best)) : null;
    default:
      return null;
  }
}
function Session({
  session,
  refresh,
  expire,
  restart,
}: {
  session: ReplayStart;
  refresh: () => void;
  expire: () => void;
  restart: () => void;
}) {
  const game = useGameChrome();
  const answer = useReplayAnswer(session.replayId);
  const [index, setIndex] = useState(0);
  const [notice, setNotice] = useState("");
  const item = session.items[index];
  const result = answer.data;
  const total = session.items.length;
  useEffect(() => {
    if (index >= 0) document.getElementById("replay-heading")?.focus();
  }, [index]);
  if (!item)
    return (
      <>
        <Heading id="replay-heading" tabIndex={-1} level={1}>
          {result?.score ? correctScore(scoreText(result.score)) : practiceCopy.sessionIncomplete}
        </Heading>
        {notice && <Text role="status">{notice}</Text>}
        {game && result?.score && <Text>{comparison(result, session.best)}</Text>}
        <Button onClick={restart}>{terms.replay}</Button>
      </>
    );
  function next() {
    if (index + 1 < total) answer.reset();
    setIndex((i) => i + 1);
  }
  return (
    <>
      <Heading level={1} id="replay-heading" tabIndex={-1} aria-live="polite">
        {questionOf(index + 1, total)}
      </Heading>
      <Progress
        value={index + (result ? 1 : 0)}
        max={total}
        aria-label={practiceCopy.questionsAnswered}
      />
      {notice && <Text role="status">{notice}</Text>}
      <fieldset disabled={answer.isPending}>
        <FollowUpQuestion
          key={item.itemId}
          id={`replay-${item.itemId}`}
          prompt={item.prompt}
          multiple={item.multiple}
          options={item.options.map((o) => ({ id: o.id, content: o.text }))}
          status={result ? (result.correct ? "correct" : "incorrect") : "unanswered"}
          {...(result
            ? {
                correctIds: result.correctIds,
                explanation: result.explanation,
                ...(game ? { xpAwarded: result.xpAwarded, practice: result.practice } : {}),
              }
            : {})}
          onSubmit={(choice) => {
            setNotice("");
            answer.mutate(
              { itemId: item.itemId, choice: [...choice] },
              {
                onSuccess: (reply) => {
                  if (reply.complete) void refresh();
                },
                onError: (error) => {
                  if (error instanceof ApiError && error.code === "replay_not_found") expire();
                  else if (error instanceof ApiError && error.status === 409) {
                    setNotice(describeApiError(error));
                    next();
                  }
                },
              },
            );
          }}
        />
      </fieldset>
      {answer.error && !notice && <ErrorView error={answer.error} />}
      {result && (
        <>
          {game && (
            <Text>
              {item.lastTime === null
                ? practiceCopy.newQuestion
                : item.lastTime === "correct"
                  ? practiceCopy.lastTimeCorrect
                  : practiceCopy.lastTimeMissed}
            </Text>
          )}
          <Button onClick={next}>{practiceCopy.next}</Button>
        </>
      )}
    </>
  );
}
