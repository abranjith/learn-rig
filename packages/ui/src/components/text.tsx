import type { ComponentPropsWithoutRef, ElementType } from "react";

export type TextProps<T extends ElementType = "p"> = {
  /** The element to render; defaults to a paragraph. */
  readonly as?: T;
} & Omit<ComponentPropsWithoutRef<T>, "as">;

/**
 * Placeholder text component using semantic token classes only.
 * FEAT-014 replaces it with the design system's typography component.
 */
export function Text<T extends ElementType = "p">({ as, className, ...rest }: TextProps<T>) {
  const Component: ElementType = as ?? "p";
  const classes = className ? `text-fg ${className}` : "text-fg";
  return <Component className={classes} {...rest} />;
}
