import { Button, Heading, Label, Text, Textarea } from "@learn-rig/ui";
import { useId } from "react";
import { planCopy as copy } from "../../copy/plan.js";
import { updateCopy } from "../../copy/update.js";
import { ErrorView } from "../shell/error-view.js";
import { type Answers, answersNote } from "./answers.js";
import { WebChoice } from "./share-names.js";
import { MAX_NOTE, type ReviseTarget, useRevise, validNote } from "./use-revise.js";

/** The agent's questions, each with its answer. All answers go to the agent in one request. */
export function Questions({
  questions,
  answers,
  disabled,
  target,
}: {
  questions: readonly string[];
  answers: Answers;
  /** Nothing can be sent now. Answers can still be written. */
  disabled: boolean;
  target: ReviseTarget;
}) {
  const id = useId();
  const revise = useRevise(target);
  if (questions.length === 0) return null;
  const note = answersNote(questions, answers.answers);
  const tooLong = note.length > MAX_NOTE;
  const { update, privateDraft } = target;
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-xl border border-border bg-surface p-4"
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || answers.unsent === 0) return;
          void revise.send(note).then((job) => job !== undefined && answers.markSent(job));
        }}
      >
        <div className="space-y-1">
          <Heading level={2} id={`${id}-title`}>
            {copy.questions}
          </Heading>
          <Text size="sm" tone="muted">
            {copy.questionsHint}
          </Text>
        </div>
        <ol className="space-y-4">
          {questions.map((question, index) => (
            <li key={question} className="space-y-2">
              <Label className="leading-normal wrap-anywhere" htmlFor={`${id}-${index}`}>
                {question}
              </Label>
              <Textarea
                id={`${id}-${index}`}
                className="min-h-20"
                autoComplete="off"
                placeholder={copy.answerEmpty}
                value={answers.answers[question] ?? ""}
                onChange={(event) => answers.answer(question, event.target.value)}
              />
            </li>
          ))}
        </ol>
        {update !== undefined && answers.unsent > 0 && (
          <WebChoice
            web={revise.web}
            onChange={revise.setWeb}
            hint={updateCopy.webOn}
            shared={revise.shared}
          />
        )}
        {tooLong && <Text role="alert">{copy.answersTooLong(note.length - MAX_NOTE)}</Text>}
        {revise.error && <ErrorView error={revise.error} />}
        <div className="space-y-2">
          <Button
            type="submit"
            variant="outline"
            aria-describedby={`${id}-send`}
            disabled={disabled || revise.pending || answers.unsent === 0 || !validNote(note)}
          >
            {update === undefined ? copy.updatePlan : updateCopy.submit}
          </Button>
          <Text id={`${id}-send`} size="sm" tone="muted">
            {update !== undefined
              ? copy.answersUpdateHint
              : privateDraft
                ? copy.answersPrivateHint
                : copy.answersHint}
          </Text>
        </div>
      </form>
    </section>
  );
}
