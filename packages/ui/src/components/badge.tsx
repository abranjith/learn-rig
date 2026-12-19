import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/cn.ts";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      tone: {
        yellow: "bg-hl-yellow-soft text-hl-yellow-ink",
        mint: "bg-hl-mint-soft text-hl-mint-ink",
        coral: "bg-hl-coral-soft text-hl-coral-ink",
        lilac: "bg-hl-lilac-soft text-hl-lilac-ink",
        sky: "bg-hl-sky-soft text-hl-sky-ink",
        neutral: "bg-surface-sunken text-fg-muted",
        accent: "bg-accent-subtle text-fg",
        success: "bg-success-subtle text-fg",
        warning: "bg-warning-subtle text-fg",
        danger: "bg-danger-subtle text-fg",
        info: "bg-info-subtle text-fg",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

/** At most one status chip per item; never use a chip for metadata (ids, counts, policy). Show default states with no chip. */
function Badge({
  className,
  tone = "neutral",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";

  return (
    <Comp
      data-slot="badge"
      data-tone={tone}
      className={cn(badgeVariants({ tone }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
