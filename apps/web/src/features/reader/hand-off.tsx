import { Button } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { type AvailableRig, readerPath } from "../rig-home/topic-list.js";
import { nextNode } from "./next-node.js";

export function HandOff({
  rig,
  node,
  deeper,
  children,
}: {
  rig: AvailableRig;
  node: string;
  deeper?: string | undefined;
  children?: ReactNode;
}) {
  const next = nextNode(rig, node);
  return (
    <div className="space-y-4">
      {children}
      <div className="flex flex-wrap gap-2">
        {next && (
          <Button asChild>
            <Link to={readerPath(rig.uuid, next.id, next.level)}>Next topic · {next.title}</Link>
          </Button>
        )}
        {deeper && (
          <Button variant="outline" asChild>
            <Link preventScrollReset to={readerPath(rig.uuid, node, deeper)}>
              Go deeper
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
