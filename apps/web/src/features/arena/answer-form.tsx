import { MAX_ANSWER_CHARS, MAX_SECTION_CHARS, type ScenarioDetail } from "@learn-rig/contract";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Text,
  Textarea,
} from "@learn-rig/ui";
import { useEffect, useId, useState } from "react";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useSubmitAnswer } from "../../api/queries.js";
import {
  answerLimit,
  challengesCopy,
  characterCount,
  totalCharacters,
} from "../../copy/challenges.js";
import { clearDraft, readDraft, writeDraft } from "../../lib/storage.js";

const count = new Intl.NumberFormat("en");
const isBlank = (text: string | undefined) => (text ?? "").trim() === "";

/** The round-1 answer: one text per template section, kept as a draft on this device. */
export function AnswerForm({
  rig,
  scenario,
  onSubmitted,
}: {
  rig: string;
  scenario: ScenarioDetail;
  onSubmitted: (attempt: number) => void;
}) {
  const id = useId();
  const [sections, setSections] = useState<Record<string, string>>(() =>
    readDraft(rig, scenario.id),
  );
  const [confirming, setConfirming] = useState(false);
  const submit = useSubmitAnswer(rig, scenario.id);

  useEffect(() => {
    const timer = setTimeout(() => writeDraft(rig, scenario.id, sections), 500);
    return () => clearTimeout(timer);
  }, [rig, scenario.id, sections]);

  const texts = scenario.template.map(({ id: key }) => sections[key] ?? "");
  const total = texts.reduce((sum, text) => sum + text.length, 0);
  const allBlank = texts.every((text) => isBlank(text));
  const tooLong = total > MAX_ANSWER_CHARS || texts.some((text) => text.length > MAX_SECTION_CHARS);
  const blank = scenario.template.filter(({ id: key }) => isBlank(sections[key]));

  function send() {
    const body = Object.fromEntries(
      scenario.template.map(({ id: key }) => [key, sections[key] ?? ""]),
    );
    // mutateAsync, not mutate callbacks: the refetch that follows a submit can unmount this
    // form, and per-call callbacks never run after an unmount.
    submit.mutateAsync(body).then(
      (attempt) => {
        clearDraft(rig, scenario.id);
        setConfirming(false);
        onSubmitted(attempt.id);
      },
      () => setConfirming(false),
    );
  }

  return (
    <form
      className="space-y-5"
      aria-label={challengesCopy.yourAnswer}
      onSubmit={(event) => {
        event.preventDefault();
        if (!allBlank && !tooLong) setConfirming(true);
      }}
    >
      {scenario.template.map((section) => {
        const value = sections[section.id] ?? "";
        const field = `${id}-${section.id}`;
        return (
          <div key={section.id} className="space-y-1.5">
            <Label htmlFor={field}>{section.label}</Label>
            <Text id={`${field}-guidance`} size="sm" tone="muted">
              {section.guidance}
            </Text>
            <Textarea
              id={field}
              rows={6}
              value={value}
              aria-describedby={`${field}-guidance ${field}-count`}
              aria-invalid={value.length > MAX_SECTION_CHARS || undefined}
              onChange={(event) =>
                setSections((current) => ({ ...current, [section.id]: event.target.value }))
              }
            />
            <Text
              id={`${field}-count`}
              size="sm"
              tone="muted"
              className={value.length > MAX_SECTION_CHARS ? "text-danger" : undefined}
            >
              {characterCount(count.format(value.length), count.format(MAX_SECTION_CHARS))}
            </Text>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={allBlank || tooLong || submit.isPending}>
          {challengesCopy.submitAnswer}
        </Button>
        <Text as="span" size="sm" tone="muted">
          {totalCharacters(count.format(total), count.format(MAX_ANSWER_CHARS))}
        </Text>
      </div>
      <div role="status">
        {tooLong && (
          <Text size="sm" className="text-danger">
            {answerLimit(count.format(MAX_SECTION_CHARS), count.format(MAX_ANSWER_CHARS))}
          </Text>
        )}
        {submit.error && (
          <Text size="sm" className="text-danger">
            {submit.error instanceof ApiError
              ? describeApiError(submit.error)
              : challengesCopy.sendFailed}
          </Text>
        )}
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{challengesCopy.submitYourAnswer}</DialogTitle>
            <DialogDescription>{challengesCopy.submitHint}</DialogDescription>
          </DialogHeader>
          {blank.length > 0 && (
            <Text size="sm">
              {challengesCopy.blankSections} {blank.map(({ label }) => label).join(", ")}.
            </Text>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{challengesCopy.keepEditing}</Button>
            </DialogClose>
            <Button onClick={send} disabled={submit.isPending}>
              {challengesCopy.submit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
