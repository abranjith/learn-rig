import {
  type ArenaRound,
  type GradeFailure,
  MAX_FOLLOW_UP_ANSWER_CHARS,
  type ScenarioDetail,
  type Submission,
} from "@learn-rig/contract";
import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Heading,
  Label,
  MentorMessage,
  RubricScore,
  Text,
  Textarea,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useAnswerFollowUps, useFinishAttempt, useRetryRound } from "../../api/queries.js";
import {
  challengesCopy,
  characterCount,
  limitReset,
  points,
  roundFeedback,
} from "../../copy/challenges.js";
import { cli } from "../../copy/cli.js";
import { writeDraft } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";
import { useGameChrome } from "../game/use-game-chrome.js";

export interface ArenaContext {
  readonly rig: string;
  readonly mentor: string;
  readonly noun: string;
  readonly scenario: ScenarioDetail;
}

const NOT_RETRYABLE = new Set<GradeFailure["code"]>(["scenario_changed", "invalid_input"]);

function failureText(failure: GradeFailure) {
  switch (failure.code) {
    case "scenario_changed":
      return challengesCopy.updated;
    case "usage_limited":
      return failure.resetsAt ? limitReset(failure.resetsAt) : challengesCopy.usageLimit;
    case "agent_unavailable":
      return (
        <>
          <span>{challengesCopy.agentUnavailable}</span> <code>{cli.grade}</code>.
        </>
      );
    case "auth_required":
      return (
        <>
          <span>{challengesCopy.signIn}</span> <code>{cli.grade}</code>.
        </>
      );
    case "rig_unavailable":
      return challengesCopy.missingFolder;
    case "interrupted":
      return challengesCopy.interrupted;
    case "invalid_output":
      return challengesCopy.invalidResponse;
    case "invalid_input":
      return challengesCopy.invalidAnswer;
    default:
      return challengesCopy.gradingFailed;
  }
}

function sectionsOf(submission: Submission): Record<string, string> {
  const round1 = submission.rounds.find(({ roundNo }) => roundNo === 1);
  return round1 && "sections" in round1.answer ? round1.answer.sections : {};
}

function FailureNotice({
  context,
  submission,
  round,
  onNewAttempt,
}: {
  context: ArenaContext;
  submission: Submission;
  round: ArenaRound;
  onNewAttempt: () => void;
}) {
  const retry = useRetryRound(context.rig, context.scenario.id);
  const failure = round.failure ?? { code: "interrupted" as const, message: "unknown" };
  return (
    <div className="space-y-3 rounded-md border border-border p-4" role="status">
      <Text>{failureText(failure)}</Text>
      <div className="flex flex-wrap gap-2">
        {failure.code === "scenario_changed" ? (
          <Button
            onClick={() => {
              writeDraft(context.rig, context.scenario.id, sectionsOf(submission));
              onNewAttempt();
            }}
          >
            {challengesCopy.startAgain}
          </Button>
        ) : (
          !NOT_RETRYABLE.has(failure.code) && (
            <Button
              disabled={retry.isPending}
              onClick={() => retry.mutate({ id: submission.id, round: round.roundNo })}
            >
              {challengesCopy.retry}
            </Button>
          )
        )}
      </div>
      {retry.error && (
        <Text size="sm" className="text-danger">
          {retry.error instanceof ApiError
            ? describeApiError(retry.error)
            : challengesCopy.gradingDidNotStart}
        </Text>
      )}
    </div>
  );
}

function GradeView({
  context,
  round,
  sections,
}: {
  context: ArenaContext;
  round: ArenaRound;
  sections: Record<string, string>;
}) {
  const game = useGameChrome();
  const grade = round.grade;
  if (!grade) return null;
  const labels = Object.fromEntries(context.scenario.template.map(({ id, label }) => [id, label]));
  const gaps = new Map<string, (typeof grade.gaps)[number][]>();
  for (const gap of grade.gaps) gaps.set(gap.section, [...(gaps.get(gap.section) ?? []), gap]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Heading level={3}>
          {challengesCopy.round} {round.roundNo}
        </Heading>
        {round.firstPass && game && <Badge tone="accent">{challengesCopy.count50XP}</Badge>}
      </div>
      <MentorMessage name={context.mentor} caption={roundFeedback(round.roundNo)}>
        {grade.summary}
      </MentorMessage>
      <RubricScore
        dimensions={grade.dimensions}
        score={grade.score}
        maxScore={grade.maxScore}
        passPoints={grade.passPoints}
        passed={grade.passed}
        sectionLabels={labels}
      />
      {gaps.size > 0 && (
        <section className="space-y-3">
          <Heading level={4}>{challengesCopy.gaps}</Heading>
          {[...gaps].map(([section, items]) => (
            <div key={section} className="space-y-1">
              <Text className="font-medium">{labels[section] ?? section}</Text>
              <ul className="list-disc space-y-1 pl-5">
                {items.map((gap) => (
                  <li key={gap.text}>
                    <Text as="span" size="sm">
                      {gap.text}
                    </Text>
                  </li>
                ))}
              </ul>
              {sections[section] !== undefined && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-fg-muted">
                    {challengesCopy.yourAnswer}
                  </summary>
                  <p className="whitespace-pre-wrap pt-1">{sections[section]}</p>
                </details>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function FollowUpForm({ context, submission }: { context: ArenaContext; submission: Submission }) {
  const id = useId();
  const round1 = submission.rounds.find(({ roundNo }) => roundNo === 1);
  const questions = round1?.grade?.followUps ?? [];
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [finishing, setFinishing] = useState(false);
  const send = useAnswerFollowUps(context.rig, context.scenario.id);
  const finish = useFinishAttempt(context.rig, context.scenario.id);
  const filled = questions
    .map(({ n }) => ({ question: n, text: answers[n] ?? "" }))
    .filter(({ text }) => text.trim() !== "");
  const tooLong = filled.some(({ text }) => text.length > MAX_FOLLOW_UP_ANSWER_CHARS);
  const error = send.error ?? finish.error;
  return (
    <section className="space-y-4" aria-labelledby={`${id}-title`}>
      <Heading level={3} id={`${id}-title`}>
        {challengesCopy.followUpQuestions}
      </Heading>
      <Text tone="muted">{challengesCopy.answerWhatYouCanRound2}</Text>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (filled.length > 0 && !tooLong) send.mutate({ id: submission.id, answers: filled });
        }}
      >
        {questions.map(({ n, question }) => {
          const field = `${id}-${n}`;
          const value = answers[n] ?? "";
          return (
            <div key={n} className="space-y-1.5">
              <Label htmlFor={field}>
                {n}. {question}
              </Label>
              <Textarea
                id={field}
                rows={3}
                value={value}
                aria-describedby={`${field}-count`}
                onChange={(event) =>
                  setAnswers((current) => ({ ...current, [n]: event.target.value }))
                }
              />
              <Text
                id={`${field}-count`}
                size="sm"
                tone="muted"
                className={value.length > MAX_FOLLOW_UP_ANSWER_CHARS ? "text-danger" : undefined}
              >
                {characterCount(value.length, MAX_FOLLOW_UP_ANSWER_CHARS)}
              </Text>
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={filled.length === 0 || tooLong || send.isPending}>
            {challengesCopy.answerFollowUps}
          </Button>
          <Button type="button" variant="outline" onClick={() => setFinishing(true)}>
            {challengesCopy.finishWithoutAnswering}
          </Button>
        </div>
      </form>
      {error && (
        <Text size="sm" className="text-danger" role="status">
          {error instanceof ApiError ? describeApiError(error) : challengesCopy.theRequestFailed}
        </Text>
      )}
      <Dialog open={finishing} onOpenChange={setFinishing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{challengesCopy.finishThisAttempt}</DialogTitle>
            <DialogDescription>{challengesCopy.yourRound1ScoreStandsAnd}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{challengesCopy.keepAnswering}</Button>
            </DialogClose>
            <Button
              disabled={finish.isPending}
              onClick={() => finish.mutate(submission.id, { onSettled: () => setFinishing(false) })}
            >
              {challengesCopy.finish}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function FinalResult({
  context,
  submission,
  onNewAttempt,
}: {
  context: ArenaContext;
  submission: Submission;
  onNewAttempt: () => void;
}) {
  const last = [...submission.rounds].reverse().find(({ status }) => status === "graded");
  const rubric = context.scenario.rubric;
  const met = new Set(
    (last?.grade?.dimensions ?? []).flatMap(({ properties }) =>
      properties.filter(({ met: ok }) => ok).map(({ id }) => id),
    ),
  );
  return (
    <section className="space-y-4">
      <Heading level={3}>{challengesCopy.finalResult}</Heading>
      {last?.grade && (
        <Text>
          {points(last.grade.score, last.grade.maxScore)} ·{" "}
          {last.grade.passed ? challengesCopy.passed : challengesCopy.notPassedYet}
        </Text>
      )}
      {submission.reference !== undefined && (
        <section className="space-y-2">
          <Heading level={4}>
            {challengesCopy.oneValid} {context.noun}
          </Heading>
          <p className="whitespace-pre-wrap text-sm">{submission.reference}</p>
          <Text size="sm" tone="muted">
            {challengesCopy.exampleHint}
          </Text>
        </section>
      )}
      {rubric && last?.grade && (
        <section className="space-y-2">
          <Heading level={4}>{challengesCopy.theFullChecklist}</Heading>
          <RubricScore
            dimensions={rubric.dimensions.map((dimension) => {
              const properties = dimension.properties.map((property) => ({
                ...property,
                met: met.has(property.id),
              }));
              return {
                id: dimension.id,
                label: dimension.label,
                score: properties.filter((p) => p.met).reduce((sum, p) => sum + p.points, 0),
                maxScore: properties.reduce((sum, p) => sum + p.points, 0),
                properties,
              };
            })}
            score={last.grade.score}
            maxScore={last.grade.maxScore}
            passPoints={rubric.passPoints}
            passed={last.grade.passed}
          />
        </section>
      )}
      <Button onClick={onNewAttempt}>{challengesCopy.tryAgain}</Button>
    </section>
  );
}

/** One attempt: its rounds, the follow-up round, and the result once final. */
export function AttemptView({
  context,
  submission,
  onNewAttempt,
}: {
  context: ArenaContext;
  submission: Submission;
  onNewAttempt: () => void;
}) {
  const sections = sectionsOf(submission);
  return (
    <section className="space-y-6" aria-label={challengesCopy.attempt}>
      {!submission.current && (
        <Text role="note" className="rounded-md border border-border p-3">
          {challengesCopy.olderAttempt}
        </Text>
      )}
      {submission.rounds.map((round) => {
        if (round.status === "pending" || round.status === "grading") {
          return (
            <div key={round.roundNo} role="status" className="space-y-1">
              <Text>{challengesCopy.checkingYourAnswer}</Text>
              {round.jobId && (
                <Link className="text-accent underline" to={paths.activityTask(round.jobId)}>
                  {challengesCopy.openTask}
                </Link>
              )}
            </div>
          );
        }
        if (round.status === "failed") {
          return (
            <FailureNotice
              key={round.roundNo}
              context={context}
              submission={submission}
              round={round}
              onNewAttempt={onNewAttempt}
            />
          );
        }
        return (
          <GradeView key={round.roundNo} context={context} round={round} sections={sections} />
        );
      })}
      {submission.state === "awaiting_followup" && (
        <FollowUpForm context={context} submission={submission} />
      )}
      {submission.state === "final" && (
        <FinalResult context={context} submission={submission} onNewAttempt={onNewAttempt} />
      )}
    </section>
  );
}
