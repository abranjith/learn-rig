import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/button.tsx";
import { cn } from "../lib/cn.ts";

/** The key that moves focus to an open toast's action (the same key Radix uses). */
export const TOAST_HOTKEY = "F8";
/** Milliseconds between showing a toast and filling its live region. */
const ANNOUNCE_DELAY = 100;

export interface ToastProps {
  readonly message: string;
  /** An optional action such as Undo; choosing it also closes the toast. */
  readonly action?: { readonly label: string; readonly onClick: () => void } | undefined;
  /**
   * Read out after the message when there is an action, to say how to reach it by keyboard,
   * e.g. "Press F8 to undo." (see `TOAST_HOTKEY`).
   */
  readonly actionHint?: string | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Milliseconds before the toast closes by itself. Paused while hovered or focused. */
  readonly duration: number;
  readonly className?: string;
}

function supportsPopover() {
  return (
    typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function"
  );
}

/**
 * One status message in the top layer (`popover="manual"`, so it never steals focus or light
 * dismisses). A visually hidden live region announces it after it mounts, so screen readers
 * hear it. The timer pauses while the pointer or focus is on the toast; `TOAST_HOTKEY` moves
 * focus to the action, and Escape or the action returns focus where it was.
 * Without popover support it is a fixed box at the bottom of the page.
 */
export function Toast({
  message,
  action,
  actionHint,
  open,
  onOpenChange,
  duration,
  className,
}: ToastProps) {
  const ref = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const change = useRef(onOpenChange);
  change.current = onOpenChange;
  const popover = supportsPopover();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const paused = hovered || focused;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!popover || !element || !open) return;
    if (!element.matches(":popover-open")) element.showPopover();
    return () => {
      if (element.isConnected && element.matches(":popover-open")) element.hidePopover();
    };
  }, [open, popover]);

  // Emptied, then filled a moment later: screen readers often skip a region inserted with its
  // text, or text that is set to what it already was.
  useEffect(() => {
    setAnnouncement("");
    if (!open) return;
    const text = action && actionHint ? `${message} ${actionHint}` : message;
    const timer = window.setTimeout(() => setAnnouncement(text), ANNOUNCE_DELAY);
    return () => window.clearTimeout(timer);
  }, [open, message, action, actionHint]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message or action restarts the timer.
  useEffect(() => {
    if (!open || paused) return;
    const timer = window.setTimeout(() => change.current(false), duration);
    return () => window.clearTimeout(timer);
  }, [open, duration, message, action, paused]);

  const hasAction = action !== undefined;
  useEffect(() => {
    if (!open || !hasAction) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== TOAST_HOTKEY || event.defaultPrevented) return;
      const button = actionRef.current;
      if (!button) return;
      event.preventDefault();
      if (!ref.current?.contains(document.activeElement)) {
        returnTo.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      button.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, hasAction]);

  function close() {
    const target = returnTo.current;
    returnTo.current = null;
    if (target?.isConnected && ref.current?.contains(document.activeElement)) target.focus();
    onOpenChange(false);
  }

  return (
    <>
      <div role="status" data-slot="toast-status" className="sr-only">
        {announcement}
      </div>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the live region above speaks for the toast; this box only pauses the timer on hover and focus and closes on Escape from its action.
        <div
          ref={ref}
          data-slot="toast"
          data-paused={paused || undefined}
          popover={popover ? "manual" : undefined}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setFocused(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              close();
            }
          }}
          className={cn(
            "fixed inset-auto bottom-6 left-1/2 z-50 m-0 flex w-max max-w-[calc(100%-2rem)] items-center gap-4 rounded-lg border border-border bg-surface-raised py-2 pr-2 pl-4 text-sm text-fg shadow-lg",
            className,
          )}
        >
          <span>{message}</span>
          {action && (
            <Button
              ref={actionRef}
              variant="ghost"
              size="sm"
              onClick={() => {
                action.onClick();
                close();
              }}
            >
              {action.label}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
