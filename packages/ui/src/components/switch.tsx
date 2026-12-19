import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/cn.ts";

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default";
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer inline-flex shrink-0 items-center justify-center rounded-full border-[1.5px] border-border-strong bg-surface transition-colors outline-none hover:border-fg focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger! data-[state=checked]:border-primary data-[state=checked]:bg-primary [--track:40px] [--height:24px] data-[size=sm]:[--track:34px] data-[size=sm]:[--height:20px] w-(--track) h-(--height)",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none size-[calc(var(--height)-6px)] shrink-0 rounded-full bg-fg-muted transition-transform [--travel:calc((var(--track)-var(--height))/2)] -translate-x-(--travel) data-[state=checked]:translate-x-(--travel) data-[state=checked]:bg-primary-fg"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
