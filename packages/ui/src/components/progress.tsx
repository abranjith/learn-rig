import { Progress as ProgressPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/cn.ts";

/** Determinate progress bar. Unlike the shadcn original, it passes `value` and `max` to the
 * root, so `aria-valuenow` and `aria-valuemax` are set, and the fill honours `max`. */
function Progress({
  className,
  value,
  max = 100,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  const safeMax = max > 0 ? max : 100;
  const percent = Math.min(100, Math.max(0, ((value ?? 0) / safeMax) * 100));
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value}
      max={safeMax}
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-accent/20", className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="h-full w-full flex-1 bg-accent transition-all"
        style={{ transform: `translateX(-${100 - percent}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
