import { useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "../components/button.tsx";
import { cn } from "../lib/cn.ts";

export interface ToastProps {
  readonly message: string;
  /** An optional action such as Undo; choosing it also closes the toast. */
  readonly action?: { readonly label: string; readonly onClick: () => void } | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Milliseconds before the toast closes by itself. */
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
 * dismisses). It closes after `duration`, on its action, or on Escape while focus is inside.
 * Without popover support it is a fixed box at the bottom of the page.
 */
export function Toast({ message, action, open, onOpenChange, duration, className }: ToastProps) {
  const ref = useRef<HTMLDivElement>(null);
  const change = useRef(onOpenChange);
  change.current = onOpenChange;
  const popover = supportsPopover();

  useLayoutEffect(() => {
    const element = ref.current;
    if (!popover || !element || !open) return;
    if (!element.matches(":popover-open")) element.showPopover();
    return () => {
      if (element.isConnected && element.matches(":popover-open")) element.hidePopover();
    };
  }, [open, popover]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message restarts the timer.
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => change.current(false), duration);
    return () => window.clearTimeout(timer);
  }, [open, duration, message]);

  if (!open) return null;
  return (
    <div
      ref={ref}
      role="status"
      data-slot="toast"
      popover={popover ? "manual" : undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onOpenChange(false);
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
          variant="ghost"
          size="sm"
          onClick={() => {
            action.onClick();
            onOpenChange(false);
          }}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
