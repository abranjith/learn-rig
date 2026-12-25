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
  Textarea,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { planCopy as copy } from "../../copy/plan.js";
import { updateCopy } from "../../copy/update.js";
import { ErrorView } from "../shell/error-view.js";
import { WebChoice } from "./share-names.js";
import { MAX_NOTE, type ReviseTarget, useRevise, validNote } from "./use-revise.js";

/** Asks the agent for a bigger change. What was typed stays until a task has started. */
export function AskForChangesDialog({
  disabled,
  target,
}: {
  disabled: boolean;
  target: ReviseTarget;
}) {
  const { privateDraft, update } = target;
  const { send, web, setWeb, shared, pending, error, reset } = useRevise(target);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const id = useId();
  const ready = validNote(note);

  async function submit() {
    if (disabled || (await send(note)) === undefined) return;
    setOpen(false);
    setNote("");
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={disabled} variant="outline">
          {copy.askForChanges}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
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
          {error && <ErrorView error={error} />}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">
                {copy.cancel}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!ready || disabled || pending}>
              {update === undefined ? copy.sendRequest : updateCopy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
