import { useEffect, useState } from "react";
import { jobPending, useJob } from "../../api/queries.js";
import { planCopy as copy } from "../../copy/plan.js";
import { type PlanAnswers, readPlanAnswers, writePlanAnswers } from "../../lib/storage.js";
import { MAX_NOTE } from "./use-revise.js";

/** Less of a question than this no longer says which one it is. */
const MIN_QUESTION = 40;

const shorten = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/**
 * One request with every answer. Long questions are shortened to make room, but an answer never
 * is: the result can then be longer than the agent takes.
 */
export function answersNote(
  questions: readonly string[],
  answers: Readonly<Record<string, string>>,
): string {
  const given = questions.flatMap((question) => {
    const answer = answers[question]?.trim() ?? "";
    return answer === "" ? [] : [{ question, answer }];
  });
  const write = (max: number) =>
    given
      .map(({ question, answer }) => `${copy.answerTo(shorten(question, max))}${answer}`)
      .join("\n\n");
  let max = Math.max(MIN_QUESTION, ...given.map(({ question }) => question.length));
  while (max > MIN_QUESTION && write(max).length > MAX_NOTE) max -= 1;
  return write(max);
}

/**
 * What the learner typed under the agent's questions. It stays in this tab until the task it was
 * sent with has worked, so a reload or a failed task loses nothing.
 */
export function usePlanAnswers(rig: string, questions: readonly string[]) {
  const [saved, setSaved] = useState<PlanAnswers>(() => readPlanAnswers(rig));
  const { data: sent, isError } = useJob(saved.sent?.job);

  function save(change: (before: PlanAnswers) => PlanAnswers) {
    setSaved((before) => {
      const next = change(before);
      writePlanAnswers(rig, next);
      return next;
    });
  }

  // A task that can't be found took no answers with it, as far as the page can tell.
  const ended =
    sent && !jobPending(sent.status) ? sent.status : isError && !sent ? "failed" : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs once, when the task has ended.
  useEffect(() => {
    if (ended === undefined) return;
    save(({ answers, sent }) => ({
      answers:
        ended === "succeeded"
          ? Object.fromEntries(
              // What was typed since then hasn't been sent.
              Object.entries(answers).filter(
                ([question, text]) => sent?.answers[question] !== text,
              ),
            )
          : answers,
    }));
  }, [ended]);

  const answers = saved.answers;
  const isSent = (question: string) =>
    saved.sent !== undefined && saved.sent.answers[question] === answers[question];
  return {
    answers,
    answer: (question: string, text: string) =>
      save((before) => ({ ...before, answers: { ...before.answers, [question]: text } })),
    markSent: (job: string) => save((before) => ({ ...before, sent: { job, answers } })),
    /** Answers the agent hasn't been given yet. */
    unsent: questions.filter(
      (question) => (answers[question]?.trim() ?? "") !== "" && !isSent(question),
    ).length,
  };
}
export type Answers = ReturnType<typeof usePlanAnswers>;
