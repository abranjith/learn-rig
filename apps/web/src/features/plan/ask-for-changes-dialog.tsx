import { type OpenWeb, reviseArgsSchema } from "@learn-rig/contract";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
  Text,
  Textarea,
} from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../api/client.js";
import { planKey, useStartJob } from "../../api/queries.js";
import { planCopy as copy } from "../../copy/plan.js";
import { updateCopy } from "../../copy/update.js";
import { ErrorView } from "../shell/error-view.js";
import { useSharedNames, WebChoice } from "./share-names.js";

const MAX_NOTE = 2000;
/** A long question is shortened, so there is room left for the answer. */
const MIN_ANSWER = 1000;

export function answerPrefix(question: string): string {
  const room = MAX_NOTE - MIN_ANSWER - copy.answerTo("").length;
  return copy.answerTo(
    question.length <= room ? question : `${question.slice(0, room - 1).trimEnd()}…`,
  );
}

/** Asks the agent for a bigger change. What was typed stays until a task has started. */
export function AskForChangesDialog({
  rig,
  disabled,
  gitInit = false,
  privateDraft = false,
  update,
  asked,
  onStarted,
}: {
  /** The course's UUID. */
  rig: string;
  disabled: boolean;
  gitInit?: boolean;
  privateDraft?: boolean;
  /** For an approved course, which gets changes to review: the names a search would use. */
  update?: OpenWeb | undefined;
  /** A question of the agent to answer. Each new object opens the dialog. */
  asked?: { readonly question: string } | undefined;
  onStarted: (id: string) => void;
}) {
  const client = useQueryClient();
  const start = useStartJob();
  const [web, setWeb] = useState(true);
  const shared = useSharedNames(update);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [question, setQuestion] = useState<string>();
  const prefix = useRef("");
  /** A second click can come before the first one has disabled the button. */
  const asking = useRef(false);
  const returnTo = useRef<HTMLElement | null>(null);
  /** The page can mount this again, such as when a build starts, with a question from before. */
  const handled = useRef(asked);
  const id = useId();
  const input = reviseArgsSchema.safeParse({ note: note.trim() });
  // An answer needs more than the question it was opened with.
  const ready = input.success && note.trim() !== prefix.current.trim();

  useEffect(() => {
    if (!asked || handled.current === asked) return;
    handled.current = asked;
    const next = answerPrefix(asked.question);
    const untouched = prefix.current;
    prefix.current = next;
    returnTo.current = document.activeElement as HTMLElement | null;
    setQuestion(asked.question);
    setNote((typed) => {
      if (typed.includes(next)) return typed;
      if (typed.trim() === untouched.trim()) return next;
      const both = `${typed.trimEnd()}\n\n${next}`;
      return both.length < MAX_NOTE ? both : typed;
    });
    setOpen(true);
  }, [asked]);

  async function submit() {
    if (!input.success || !ready || disabled || asking.current) return;
    asking.current = true;
    try {
      const choice = privateDraft
        ? { noResearch: true }
        : update === undefined
          ? {}
          : web
            ? await shared.agreement()
            : { noResearch: true };
      const job = await start.mutateAsync({
        op: "revise",
        rig,
        args: { ...input.data, ...choice },
        ...(gitInit ? { flags: { gitInit: true } } : {}),
      });
      setOpen(false);
      setNote("");
      prefix.current = "";
      onStarted(job.id);
    } catch (error) {
      // The mutation shows it. The plan has the names as they are now.
      if (error instanceof ApiError && error.code === "names_changed")
        void client.invalidateQueries({ queryKey: planKey(rig) });
    } finally {
      asking.current = false;
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          returnTo.current = null;
          setQuestion(undefined);
        } else start.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={disabled} variant="outline">
          {copy.askForChanges}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          if (!returnTo.current?.isConnected) return;
          event.preventDefault();
          returnTo.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{copy.askForChanges}</DialogTitle>
          <DialogDescription>
            {privateDraft
              ? copy.privateDraftHint
              : update === undefined
                ? copy.askHint
                : updateCopy.askHint}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            // React sends it on to the page around the dialog too.
            event.stopPropagation();
            void submit();
          }}
        >
          {question !== undefined && (
            <Text className="wrap-anywhere">{copy.question(question)}</Text>
          )}
          <Label htmlFor={id}>{copy.whatShouldChange}</Label>
          <Textarea
            id={id}
            {...(update === undefined ? {} : { placeholder: updateCopy.askExample })}
            value={note}
            maxLength={MAX_NOTE}
            onChange={(event) => setNote(event.target.value)}
          />
          {update !== undefined && (
            <WebChoice web={web} onChange={setWeb} hint={updateCopy.webOn} shared={shared} />
          )}
          {start.error && <ErrorView error={start.error} />}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">
                {copy.cancel}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!ready || disabled || start.isPending}>
              {update === undefined ? copy.sendRequest : updateCopy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
