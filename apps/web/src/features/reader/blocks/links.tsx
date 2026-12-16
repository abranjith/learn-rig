import { contentIdSchema, levelIdSchema } from "@learn-rig/contract";
import { Icon } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { readerPath } from "../../rig-home/topic-list.js";

export function ContentLink({
  href,
  rig,
  children,
}: {
  href: string | undefined;
  rig: string;
  children: ReactNode;
}) {
  if (href?.startsWith("node:")) {
    const [node, level, extra] = href.slice(5).split("/");
    if (
      extra === undefined &&
      contentIdSchema.safeParse(node).success &&
      (level === undefined || levelIdSchema.safeParse(level).success) &&
      node
    ) {
      return <Link to={readerPath(rig, node, level)}>{children}</Link>;
    }
  }
  if (href && /^(https:\/\/|mailto:)/i.test(href) && URL.canParse(href)) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children} <Icon name="external-link" size="sm" className="inline" />
      </a>
    );
  }
  return <>{children}</>;
}
