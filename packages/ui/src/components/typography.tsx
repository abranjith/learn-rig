import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentPropsWithoutRef, ElementType, ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import type { HighlightTone } from "../tokens/registry.ts";

export const textVariants = cva("", {
  variants: {
    tone: { default: "text-fg", muted: "text-fg-muted" },
    size: {
      xs: "text-[13px]",
      reading: "text-lg leading-[1.6] text-pretty",
      sm: "text-sm",
      base: "text-base",
      lg: "text-lg",
    },
  },
  defaultVariants: { tone: "default" },
});

export type TextProps<T extends ElementType = "p"> = {
  /** The element to render; defaults to a paragraph. */
  readonly as?: T;
} & VariantProps<typeof textVariants> &
  Omit<ComponentPropsWithoutRef<T>, "as">;

/** Body text in a token color; polymorphic through `as`. */
export function Text<T extends ElementType = "p">({
  as,
  tone,
  size,
  className,
  ...rest
}: TextProps<T>) {
  const Component: ElementType = as ?? "p";
  return <Component className={cn(textVariants({ tone, size }), className)} {...rest} />;
}

export const headingVariants = cva("text-fg font-display tracking-tight text-balance", {
  variants: {
    size: {
      lg: "text-lg font-semibold",
      xl: "text-[22px] font-bold",
      "2xl": "text-2xl font-bold",
      "3xl": "text-3xl font-bold",
      "5xl": "text-5xl font-bold",
      display: "text-[56px] leading-tight font-bold",
    },
  },
});

const DEFAULT_HEADING_SIZE = { 1: "5xl", 2: "3xl", 3: "xl", 4: "lg" } as const;

export type HeadingLevel = 1 | 2 | 3 | 4;

export type HeadingProps = {
  readonly level: HeadingLevel;
} & VariantProps<typeof headingVariants> &
  ComponentPropsWithoutRef<"h1">;

/** A section heading; `level` sets the element (h1–h4) and its default size. */
export function Heading({ level, size, className, ...rest }: HeadingProps) {
  const Component = `h${level}` as const;
  return (
    <Component
      className={cn(headingVariants({ size: size ?? DEFAULT_HEADING_SIZE[level] }), className)}
      {...rest}
    />
  );
}

export type ProseProps = ComponentPropsWithoutRef<"div">;

/**
 * Container for rendered Markdown (rig layers): typography-plugin styles with every color
 * from the theme tokens, at the reading measure.
 */
export function Prose({ className, ...rest }: ProseProps) {
  return <div className={cn("prose max-w-measure", className)} {...rest} />;
}

const swashes = {
  yellow: "shadow-[inset_0_-0.38em_var(--lr-hl-yellow)]",
  mint: "shadow-[inset_0_-0.38em_var(--lr-hl-mint)]",
  coral: "shadow-[inset_0_-0.38em_var(--lr-hl-coral)]",
  lilac: "shadow-[inset_0_-0.38em_var(--lr-hl-lilac)]",
  sky: "shadow-[inset_0_-0.38em_var(--lr-hl-sky)]",
} satisfies Record<HighlightTone, string>;

export function Highlight({
  tone = "yellow",
  children,
}: {
  tone?: HighlightTone;
  children: ReactNode;
}) {
  return (
    <mark className={cn("bg-transparent text-fg box-decoration-clone", swashes[tone])}>
      <span className="highlight-ink">{children}</span>
    </mark>
  );
}
