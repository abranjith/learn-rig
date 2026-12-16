import type { NodeDetail } from "@learn-rig/contract";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@learn-rig/ui";
import { Fragment } from "react";
import { Link } from "react-router";
import type { AvailableRig } from "../rig-home/topic-list.js";

export function ReaderBreadcrumb({
  rig,
  node,
  levels,
  current,
  onLevel,
}: {
  rig: AvailableRig;
  node: NodeDetail;
  levels: readonly string[];
  current: string;
  onLevel: (level: string) => void;
}) {
  const home = `/rigs/${rig.uuid}`;
  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link to="/">Library</Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link to={home}>{rig.title}</Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link to={`${home}#track-${node.track.id}`}>{node.track.title}</Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          {!levels.length ? <BreadcrumbPage>{node.title}</BreadcrumbPage> : node.title}
        </BreadcrumbItem>
        {levels.map((level) => (
          <Fragment key={level}>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink
                href={`#heading-${level}`}
                aria-current={level === current ? "page" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onLevel(level);
                }}
              >
                {level}
              </BreadcrumbLink>
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
