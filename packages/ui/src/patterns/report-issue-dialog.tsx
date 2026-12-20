import { type ReactNode, useId, useRef, useState } from "react";
import { Button } from "../components/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/dialog.tsx";
import { Label } from "../components/label.tsx";
import { RadioGroup, RadioGroupItem } from "../components/radio-group.tsx";
import { Textarea } from "../components/textarea.tsx";

const reasons = {
  incorrect: "Incorrect",
  outdated: "Outdated",
  unclear: "Unclear",
  source_mismatch: "Source mismatch",
  other: "Other",
} as const;

const defaults = {
  title: "Report a problem",
  reason: "Reason",
  note: "Note",
  cancel: "Cancel",
  submit: "Send report",
  remaining: (count: number) => `${count} characters remaining`,
  required: "Add a note to describe the issue.",
  reasons,
};

export type ReportReason = keyof typeof reasons;
export type ReportFeedback = { reason: ReportReason; note?: string };
type Labels = typeof defaults;
export interface ReportIssueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject: ReactNode;
  onSubmit: (feedback: ReportFeedback) => Promise<void>;
  pending?: boolean;
  error?: ReactNode;
  labels?: Partial<Omit<Labels, "reasons">> & { reasons?: Partial<Record<ReportReason, string>> };
  onCloseAutoFocus?: (event: Event) => void;
}

function ReportForm({
  onSubmit,
  pending,
  error,
  text,
  onCancel,
  first,
}: {
  onSubmit: ReportIssueDialogProps["onSubmit"];
  pending: boolean;
  error: ReactNode;
  text: Omit<Labels, "reasons"> & { reasons: Record<ReportReason, string> };
  onCancel: () => void;
  first: React.Ref<HTMLButtonElement>;
}) {
  const id = useId();
  const [reason, setReason] = useState<ReportReason>();
  const [note, setNote] = useState("");
  const needsNote = reason === "other";
  const trimmed = note.trim();
  const valid = reason !== undefined && (!needsNote || trimmed.length > 0);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || pending) return;
        void onSubmit({ reason, ...(trimmed ? { note: trimmed } : {}) }).catch(() => {});
      }}
    >
      <div className="space-y-2">
        <p id={`${id}-reason`} className="text-sm font-medium">
          {text.reason}
        </p>
        <RadioGroup
          aria-labelledby={`${id}-reason`}
          value={reason ?? ""}
          onValueChange={(value) => setReason(value as ReportReason)}
        >
          {(Object.keys(reasons) as ReportReason[]).map((value, index) => (
            <div key={value} className="flex items-center gap-2">
              <RadioGroupItem
                value={value}
                id={`${id}-${value}`}
                ref={index === 0 ? first : undefined}
              />
              <Label htmlFor={`${id}-${value}`}>{text.reasons[value]}</Label>
            </div>
          ))}
        </RadioGroup>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-note`}>{text.note}</Label>
        <Textarea
          id={`${id}-note`}
          value={note}
          maxLength={2000}
          required={needsNote}
          aria-describedby={`${id}-remaining`}
          onChange={(event) => setNote(event.target.value)}
        />
        <p id={`${id}-remaining`} className="text-sm text-fg-muted">
          {text.remaining(2000 - note.length)}
        </p>
        {needsNote && !trimmed && <p className="text-sm text-fg-muted">{text.required}</p>}
      </div>
      {error && <div role="alert">{error}</div>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          {text.cancel}
        </Button>
        <Button type="submit" disabled={!valid || pending}>
          {text.submit}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Collect structured feedback about a piece of content and leave persistence to the caller. */
export function ReportIssueDialog({
  open,
  onOpenChange,
  subject,
  onSubmit,
  pending = false,
  error,
  labels,
  onCloseAutoFocus,
}: ReportIssueDialogProps) {
  const text = { ...defaults, ...labels, reasons: { ...reasons, ...labels?.reasons } };
  const first = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          trigger.current = document.activeElement as HTMLElement | null;
          first.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (onCloseAutoFocus) onCloseAutoFocus(event);
          else {
            event.preventDefault();
            trigger.current?.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>{subject}</DialogDescription>
        </DialogHeader>
        {open && (
          <ReportForm
            onSubmit={onSubmit}
            pending={pending}
            error={error}
            text={text}
            onCancel={() => onOpenChange(false)}
            first={first}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
