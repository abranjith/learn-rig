import type { NodeDetail } from "@learn-rig/contract";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@learn-rig/ui";
import { Link } from "react-router";
import { lessonCopy } from "../../copy/lesson.js";
import * as paths from "../../routes/paths.js";
import type { AvailableRig } from "../course/types.js";
import { useViewTransitions } from "../shell/use-view-transitions.js";

/** Home › Course › Chapter. The topic itself is the page title, and depths have their switcher. */
export function ReaderBreadcrumb({ rig, node }: { rig: AvailableRig; node: NodeDetail }) {
  const course = paths.course(rig.uuid);
  const viewTransition = useViewTransitions();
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
            <Link to={course} viewTransition={viewTransition}>
              {rig.title}
            </Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link to={course} viewTransition={viewTransition}>
              {node.track.title}
            </Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
