import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";

export interface MentorMessageProps {
  /** The rig's mentor (manifest `mentor.name`). */
  readonly name: string;
  /** A short line under the name, such as "Round 1 feedback". */
  readonly caption?: string | undefined;
  /** Plain text (blank lines start new paragraphs) or rendered content. */
  readonly children: ReactNode;
  readonly className?: string;
}

/** Splits plain text on blank lines; each paragraph renders as a text node. */
function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/** A message from the rig's mentor: an initial, the name and caption, and the message. */
export function MentorMessage({ name, caption, children, className }: MentorMessageProps) {
  const initial = [...name.trim()][0]?.toUpperCase() ?? "?";
  return (
    // biome-ignore lint/a11y/useSemanticElements: a message is not a set of form controls, so <fieldset> would be wrong.
    <div
      role="group"
      aria-label={`Message from ${name}`}
      className={cn("flex gap-3", className)}
      data-pattern="mentor-message"
    >
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-sm font-semibold text-fg"
      >
        {initial}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold text-fg">{name}</span>
          {caption === undefined ? null : <span className="text-xs text-fg-muted">{caption}</span>}
        </div>
        <div className="flex flex-col gap-2 text-sm text-fg">
          {typeof children === "string"
            ? paragraphs(children).map((text, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs come from one string.
                <p key={index}>{text}</p>
              ))
            : children}
        </div>
      </div>
    </div>
  );
}
