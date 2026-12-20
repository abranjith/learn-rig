import { Button, Card, Icon, type IconName, Text, useTheme } from "@learn-rig/ui";
import { useState } from "react";
import { Link } from "react-router";
import { homeCopy } from "../../copy/home.js";
import * as paths from "../../routes/paths.js";

const STEP_ICONS: readonly IconName[] = ["library", "word", "review"];
const copy = homeCopy.howItWorks;

/** The pre-rendered walkthrough for the theme on screen (`pnpm visuals:render`). */
export function walkthroughSrc(theme: string) {
  return `/visuals/how-it-works/${theme === "dark" ? "dark" : "light"}.html`;
}

/**
 * The walkthrough is a sandboxed frame (no same-origin access) that loads only once the learner
 * opens it. The static steps above it are the full explanation without it.
 */
function Walkthrough() {
  const { resolved } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <details className="group" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="inline-flex cursor-pointer items-center gap-2 rounded-md text-sm font-medium text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
        <Icon name="sparkles" size="sm" />
        {copy.watch}
      </summary>
      {open && (
        <iframe
          className="mt-4 h-[560px] w-full rounded-card border border-border bg-bg"
          sandbox="allow-scripts"
          src={walkthroughSrc(resolved)}
          title={copy.frameTitle}
          loading="lazy"
        />
      )}
    </details>
  );
}

/**
 * First run: three steps in place of Continue. The ink button starts the suggested lesson, or
 * opens Add a course when there is nothing to suggest. "Got it" hides it for good.
 */
export function HowItWorks({
  start,
  onDismiss,
}: {
  /** The suggested lesson; without one the action is Add a course. */
  start: string | undefined;
  onDismiss: () => void;
}) {
  return (
    <Card className="gap-5 px-6" data-testid="how-it-works">
      <h2 className="font-display text-2xl font-bold">{copy.title}</h2>
      <ol className="grid gap-4 @2xl:grid-cols-3">
        {copy.steps.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-hl-yellow-soft text-hl-yellow-ink"
            >
              <Icon name={STEP_ICONS[index] ?? "dot"} size="sm" />
            </span>
            <div className="space-y-1">
              <h3 className="font-semibold">{step.title}</h3>
              <Text size="sm" tone="muted" className="text-pretty">
                {step.detail}
              </Text>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          {start ? (
            <Link to={start}>
              {copy.start}
              <Icon name="arrow-right" size="sm" />
            </Link>
          ) : (
            <Link to={paths.homeAddCourse()}>
              <Icon name="add" size="sm" />
              {homeCopy.addTitle}
            </Link>
          )}
        </Button>
        <Button variant="ghost" onClick={onDismiss}>
          {copy.gotIt}
        </Button>
      </div>
      <Walkthrough />
    </Card>
  );
}
