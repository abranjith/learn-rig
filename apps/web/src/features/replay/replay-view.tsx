import {
  REPLAY_SIZE_MAX,
  type ReplayAnswerResult,
  type ReplayScore,
  type ReplayStart,
} from "@learn-rig/contract";
import {
  Button,
  FollowUpQuestion,
  Heading,
  Progress,
  Scoreboard,
  Skeleton,
  Text,
} from "@learn-rig/ui";
import { type ReactNode, useEffect, useState } from "react";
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
  replayTitle,
  scoreOf,
  sessionLimit,
  terms,
} from "../../copy/index.js";
import { practiceCopy } from "../../copy/practice.js";
import * as paths from "../../routes/paths.js";
import { useLevelUpHold } from "../game/level-up-hold.js";
import { useGameChrome } from "../game/use-game-chrome.js";

import { ErrorView } from "../shell/error-view.js";
import { scoreboard } from "./scoreboard.js";

const scoreText = (s: ReplayScore) => scoreOf(s.correct, s.total);
/** Start, Next and Back share one row with the standard action gap, so they never touch. */
const ACTIONS = "flex flex-wrap items-center gap-4";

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
    <Button variant="outline" asChild>
      <Link to={paths.lesson(rig, node, level)}>{practiceCopy.backToTheLesson}</Link>
    </Button>
  );
  const name = game ? terms.beatYourBest : terms.practiseAgain;
  const title = (
    <Heading level={1}>{detail.data ? replayTitle(name, detail.data.title) : name}</Heading>
  );
  if (start.data)
    return (
      <>
        {title}
        <Session
          key={start.data.replayId}
          session={start.data}
          refresh={refresh}
          back={back}
          restart={() => start.mutate()}
          expire={() => {
            setExpired(true);
            start.reset();
          }}
        />
      </>
    );
  if (detail.error || questions.error)
    return (
      <>
        {title}
        <ErrorView error={detail.error ?? questions.error} />
        <div className={ACTIONS}>{back}</div>
      </>
    );
  if (!detail.data || !questions.data)
    return (
      <>
        {title}
        <Skeleton className="h-40" />
        <div className={ACTIONS}>{back}</div>
      </>
    );
  const { personalBest: best, poolSize, flaggedCount, replayable } = questions.data;
  return (
    <>
      {title}
      <Text>{replayCount(poolSize - flaggedCount, detail.data.title)}</Text>
      {game && best && (
        <Text>
          {practiceCopy.yourBest}: {scoreText(best)}
        </Text>
      )}
      {expired && (
        <Text role="alert">{game ? practiceCopy.practiceExpired : practiceCopy.expired}</Text>
      )}
      {start.error && <ErrorView error={start.error} />}
      <div className={ACTIONS}>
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
      return answer.score ? newBest(scoreText(answer.score)) : practiceCopy.newPersonalBest;
    case "below":
      return best ? bestScore(scoreText(best)) : null;
    default:
      return null;
  }
}
function Session({
  session,
  refresh,
  back,
  expire,
  restart,
}: {
  session: ReplayStart;
  refresh: () => void;
  back: ReactNode;
  expire: () => void;
  restart: () => void;
}) {
  const game = useGameChrome();
  const answer = useReplayAnswer(session.replayId);
  const [index, setIndex] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [notice, setNotice] = useState("");
  const item = session.items[index];
  useLevelUpHold(Boolean(item));
  const result = answer.data;
  const total = session.items.length;
  const answeredCount = index + (result ? 1 : 0);
  const board = game && (
    <Scoreboard
      label={practiceCopy.scores}
      items={scoreboard({
        best: session.best,
        previous: session.previous,
        round: { correct, answered: Math.min(answeredCount, total), total },
      })}
    />
  );
  useEffect(() => {
    if (index >= 0) document.getElementById("replay-heading")?.focus();
  }, [index]);
  if (!item)
    return (
      <>
        {board}
        <Heading id="replay-heading" tabIndex={-1} level={2}>
          {result?.score ? correctScore(scoreText(result.score)) : practiceCopy.sessionIncomplete}
        </Heading>
        {notice && <Text role="status">{notice}</Text>}
        {game && result?.score && <Text>{comparison(result, session.best)}</Text>}
        <div className={ACTIONS}>
          <Button onClick={restart}>{game ? terms.beatYourBest : terms.practiseAgain}</Button>
          {back}
        </div>
      </>
    );
  function next() {
    if (index + 1 < total) answer.reset();
    setIndex((i) => i + 1);
  }
  return (
    <>
      {board}
      <Heading level={2} id="replay-heading" tabIndex={-1} aria-live="polite">
        {questionOf(index + 1, total)}
      </Heading>
      <Progress value={answeredCount} max={total} aria-label={practiceCopy.questionsAnswered} />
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
                  if (reply.correct) setCorrect((n) => n + 1);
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
      {result && game && (
        <Text>
          {item.lastTime === null
            ? practiceCopy.newQuestion
            : item.lastTime === "correct"
              ? practiceCopy.lastTimeCorrect
              : practiceCopy.lastTimeMissed}
        </Text>
      )}
      <div className={ACTIONS}>
        {result && <Button onClick={next}>{practiceCopy.next}</Button>}
        {back}
      </div>
    </>
  );
}
