import {
  type ComponentProps,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

export type NextTopicCardProps = Omit<ComponentProps<"a">, "title"> & {
  /** A short line above the title, e.g. "Next topic". */
  readonly eyebrow: string;
  readonly title: ReactNode;
  /** Render into the single child element (a router link) instead of an anchor. */
  readonly asChild?: boolean;
};

const card =
  "flex items-center justify-between gap-4 rounded-xl bg-primary px-6 py-5 text-primary-fg no-underline shadow-sm motion-base hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

/** The lesson's hand-off: one large ink link to what comes next. */
export function NextTopicCard({
  eyebrow,
  title,
  asChild = false,
  className,
  children,
  ...props
}: NextTopicCardProps) {
  const body = (
    <>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="self-start rounded-sm bg-hl-yellow px-1.5 text-[13px] font-semibold text-on-highlight">
          {eyebrow}
        </span>
        <span className="font-display text-2xl font-bold text-balance">{title}</span>
      </span>
      <Icon name="arrow-right" size="lg" className="shrink-0" />
    </>
  );
  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<{ className?: string }>;
    return cloneElement(
      child,
      {
        ...props,
        "data-pattern": "next-topic-card",
        className: cn(card, className, child.props.className),
      } as Partial<{ className?: string }>,
      body,
    );
  }
  return (
    <a data-pattern="next-topic-card" className={cn(card, className)} {...props}>
      {body}
    </a>
  );
}
