import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentPropsWithoutRef, ElementType } from "react";
import { cn } from "../lib/cn.ts";

export const textVariants = cva("", {
  variants: {
    tone: { default: "text-fg", muted: "text-fg-muted" },
    size: { sm: "text-sm", base: "text-base", lg: "text-lg" },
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

export const headingVariants = cva("text-fg font-semibold tracking-tight", {
  variants: {
    size: { lg: "text-lg", xl: "text-xl", "2xl": "text-2xl", "3xl": "text-3xl" },
  },
});

const DEFAULT_HEADING_SIZE = { 1: "3xl", 2: "2xl", 3: "xl", 4: "lg" } as const;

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
