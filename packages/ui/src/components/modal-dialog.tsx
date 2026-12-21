import { Dialog as DialogPrimitive } from "radix-ui";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "../lib/cn.ts";

export interface ModalDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The dialog's accessible name. */
  readonly label: string;
  readonly children?: ReactNode;
  readonly className?: string;
}

/** True when the browser has a native modal `<dialog>` (`showModal`). */
export function supportsModalDialog() {
  return (
    typeof HTMLDialogElement !== "undefined" &&
    typeof HTMLDialogElement.prototype.showModal === "function"
  );
}

const SURFACE =
  "w-[min(100%-2rem,44rem)] max-h-[min(100dvh-4rem,40rem)] overflow-hidden rounded-xl border border-border bg-surface-raised p-0 text-fg shadow-lg";

/**
 * A modal surface on the native `<dialog>` (plan §7, platform first): the browser supplies the
 * top layer, inert page, focus trap, Escape and focus return. Without `showModal` it falls back
 * to the Radix dialog, which gives the same behaviour from script.
 */
export function ModalDialog(props: ModalDialogProps) {
  return supportsModalDialog() ? (
    <NativeModalDialog {...props} />
  ) : (
    <FallbackModalDialog {...props} />
  );
}

function NativeModalDialog({ open, onOpenChange, label, children, className }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<Element | null>(null);
  /** Whether the press that ends in the next click started on the backdrop. */
  const pressedBackdrop = useRef(false);
  const change = useRef(onOpenChange);
  change.current = onOpenChange;

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnTo.current = document.activeElement;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    function cancel(event: Event) {
      // Keep the dialog controlled: the parent closes it through `open`.
      event.preventDefault();
      change.current(false);
    }
    function close() {
      change.current(false);
      const target = returnTo.current;
      returnTo.current = null;
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    }
    dialog.addEventListener("cancel", cancel);
    dialog.addEventListener("close", close);
    return () => {
      dialog.removeEventListener("cancel", cancel);
      dialog.removeEventListener("close", close);
    };
  }, []);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a backdrop click is a pointer shortcut; Escape is the keyboard path.
    <dialog
      ref={ref}
      data-slot="modal-dialog"
      aria-label={label}
      className={cn(SURFACE, "m-auto", className)}
      {...{ closedby: "any" }}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // Both the press and the release on the backdrop: a text selection dragged out of the
        // dialog also ends in a click on it, and must not close it.
        const backdrop = pressedBackdrop.current && event.target === event.currentTarget;
        pressedBackdrop.current = false;
        if (backdrop) onOpenChange(false);
      }}
    >
      <div data-slot="modal-dialog-body" className="flex max-h-[inherit] flex-col">
        {children}
      </div>
    </dialog>
  );
}

function FallbackModalDialog({ open, onOpenChange, label, children, className }: ModalDialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          data-slot="modal-dialog"
          aria-label={label}
          aria-describedby={undefined}
          className={cn(
            SURFACE,
            "fixed top-16 left-1/2 z-50 -translate-x-1/2 data-[state=open]:animate-fade-in",
            className,
          )}
        >
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          <div data-slot="modal-dialog-body" className="flex max-h-[inherit] flex-col">
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
