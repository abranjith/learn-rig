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
import { depthLabel } from "../../copy/depth.js";
import { lessonCopy } from "../../copy/lesson.js";
import * as paths from "../../routes/paths.js";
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
  const home = paths.course(rig.uuid);
  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link to={paths.home()}>{lessonCopy.home}</Link>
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
                {depthLabel(rig.manifest.levels, Number(level.slice(1)))}
              </BreadcrumbLink>
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
