import type { ComponentProps, ReactElement } from "react";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

export type ChoiceCardProps = ComponentProps<"label"> & {
  control: ReactElement;
  state?: "correct" | "incorrect" | "answer" | undefined;
  stateLabel?: string;
};

/** The native label makes the entire answer a target for its checkbox or radio. */
export function ChoiceCard({
  control,
  children,
  state,
  stateLabel,
  className,
  htmlFor,
  ...props
}: ChoiceCardProps) {
  return (
    <label
      htmlFor={htmlFor}
      data-slot="choice-card"
      className={cn(
        "flex w-full items-start gap-3 rounded-lg border-2 p-4 leading-6 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-default [&>button]:mt-0.5",
        !state &&
          "cursor-pointer border-border bg-surface hover:border-border-strong has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-hl-yellow-soft",
        state &&
          (state === "incorrect"
            ? "border-danger bg-danger-subtle"
            : "border-success bg-success-subtle"),
        className,
      )}
      {...props}
    >
      {control}
      <span className="min-w-0 flex-1">
        {children}
        {state && (
          <span className="ml-2 inline-flex items-center gap-1 text-sm font-medium">
            <Icon name={state === "incorrect" ? "danger" : "success"} size="sm" />
            {stateLabel ?? (state === "incorrect" ? "Your answer" : "Correct answer")}
          </span>
        )}
      </span>
    </label>
  );
}
