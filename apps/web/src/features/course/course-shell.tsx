import type { RigDetail } from "@learn-rig/contract";
import {
  AccentScope,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Heading,
  Skeleton,
} from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { rigQuery } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import { planCopy } from "../../copy/plan.js";
import * as paths from "../../routes/paths.js";
import { ErrorView } from "../shell/error-view.js";
export const unavailable = {
  invalid: courseCopy.invalidFiles,
  incompatible: courseCopy.incompatible,
  missing: courseCopy.missingFolder,
  unregistered: courseCopy.unregistered,
};

export function CourseShell({
  page,
  children,
}: {
  /** The page below the course's own. */
  page?: "tools" | "plan";
  children: (rig: RigDetail) => ReactNode;
}) {
  const { course = "" } = useParams();
  const query = useQuery(rigQuery(course));
  if (query.isPending) return <Skeleton className="h-40" aria-label={courseCopy.loadingCourse} />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <section className="space-y-3">
          <Heading level={1}>{courseCopy.courseNotFound}</Heading>
          <Link className="underline" to={paths.home()}>
            {courseCopy.home}
          </Link>
        </section>
      );
    }
    return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  }
  const detail = query.data;

  return (
    <AccentScope accent={detail.accent}>
      <div key={detail.uuid} className="space-y-6">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to={paths.home()}>{courseCopy.home}</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              {page ? (
                <BreadcrumbLink asChild>
                  <Link to={paths.course(detail.uuid)}>{detail.title}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{detail.title}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {page && (
              <>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>
                    {page === "tools" ? courseCopy.tools : planCopy.page}
                  </BreadcrumbPage>
                </BreadcrumbItem>
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
        {children(detail)}
      </div>
    </AccentScope>
  );
}
