import { reviseArgsSchema } from "@learn-rig/contract";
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
import { courseCopy } from "../../copy/course.js";
import { ErrorView } from "../shell/error-view.js";

export function ReviseDialog({
  disabled,
  error,
  onSubmit,
}: {
  disabled: boolean;
  error: Error | null;
  onSubmit: (note: string, close: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const id = useId();
  const input = reviseArgsSchema.safeParse({ note: note.trim() });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setNote("");
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={disabled} variant="outline">
          {courseCopy.changeOutline}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{courseCopy.changeTheOutline}</DialogTitle>
          <DialogDescription>{courseCopy.costHint}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!input.success || disabled) return;
            onSubmit(input.data.note, () => {
              setOpen(false);
              setNote("");
            });
          }}
        >
          <Label htmlFor={id}>{courseCopy.whatShouldChange}</Label>
          <Textarea
            id={id}
            value={note}
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
          />
          {error && <ErrorView error={error} />}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">
                {courseCopy.cancel}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!input.success || disabled}>
              {courseCopy.requestChanges}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
