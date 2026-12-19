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
import { useGameChrome } from "../game/use-game-chrome.js";
import { readerPath } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";

const scoreText = (s: ReplayScore) => `${s.correct} of ${s.total}`;
export function ReplayView() {
  const { rig = "", node = "", level = "" } = useParams();
  return (
    <section className="space-y-5">
      <Replay key={readerPath(rig, node, level)} rig={rig} node={node} level={level} />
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
    <Link className="inline-block underline" to={readerPath(rig, node, level)}>
      Back to the layer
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
      <Heading level={1}>
        {game ? "Replay" : "Practise"} all {poolSize - flaggedCount} questions of{" "}
        {detail.data.title}
      </Heading>
      {game && best && <Text>Best: {scoreText(best)}</Text>}
      {expired && (
        <Text role="alert">
          {game ? "This replay expired. Start again." : "This session expired. Start again."}
        </Text>
      )}
      {start.error && <ErrorView error={start.error} />}
      <div className="flex flex-wrap items-center gap-4">
        {poolSize - flaggedCount > REPLAY_SIZE_MAX ? (
          <Text>This session supports up to {REPLAY_SIZE_MAX} questions.</Text>
        ) : replayable ? (
          <Button
            disabled={start.isPending}
            onClick={() => {
              setExpired(false);
              start.mutate();
            }}
          >
            Start
          </Button>
        ) : (
          <Text>This layer needs at least two available questions.</Text>
        )}
        {back}
      </div>
    </>
  );
}

function comparison(answer: ReplayAnswerResult, best: ReplayScore | null) {
  switch (answer.result) {
    case "first":
      return "First score recorded";
    case "matched":
      return "You matched your best";
    case "new_best":
      return best ? `New personal best! Previous best: ${scoreText(best)}` : "New personal best!";
    case "below":
      return best ? `Best: ${scoreText(best)}` : null;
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
          {result?.score
            ? `You answered ${scoreText(result.score)} correctly`
            : "Session incomplete"}
        </Heading>
        {notice && <Text role="status">{notice}</Text>}
        {game && result?.score && <Text>{comparison(result, session.best)}</Text>}
        <Button onClick={restart}>{game ? "Replay again" : "Practise again"}</Button>
      </>
    );
  function next() {
    if (index + 1 < total) answer.reset();
    setIndex((i) => i + 1);
  }
  return (
    <>
      <Heading level={1} id="replay-heading" tabIndex={-1} aria-live="polite">
        Question {index + 1} of {total}
      </Heading>
      <Progress value={index + (result ? 1 : 0)} max={total} aria-label="Questions answered" />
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
                ? "New question"
                : item.lastTime === "correct"
                  ? "Last time: correct"
                  : "Last time: missed"}
            </Text>
          )}
          <Button onClick={next}>Next</Button>
        </>
      )}
    </>
  );
}
