import { Button, Heading, SegmentedControl } from "@learn-rig/ui";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { useArena, useCourseBuild } from "../../api/queries.js";
import { courseCopy as copy } from "../../copy/course.js";
import * as paths from "../../routes/paths.js";
import { BuildPanel } from "../build/build-panel.js";
import { canContinue } from "../build/describe.js";
import { SiteRequestsLink } from "../plan/site-requests.js";
import { CourseHeader } from "./course-header.js";
import { CourseShell, unavailable } from "./course-shell.js";
import { ExplainWith } from "./explain-with.js";
import { FlowMapView, useCourseLayout } from "./flow-map-view.js";
import { courseSummary } from "./models.js";
import { MoreInCourse } from "./more-in-course.js";
import { TopicList } from "./topic-list.js";
import { type AvailableRig, parseCourseView } from "./types.js";
export function CourseView() {
  return (
    <CourseShell>
      {(rig) =>
        rig.availability === "available" ? (
          <Course rig={rig} />
        ) : (
          <>
            <Heading level={1}>{rig.title}</Heading>
            <p>{unavailable[rig.availability]}</p>
            <Button asChild variant="outline">
              <Link to={paths.courseTools(rig.uuid)}>{copy.wrong}</Link>
            </Button>
          </>
        )
      }
    </CourseShell>
  );
}
function Course({ rig }: { rig: AvailableRig }) {
  const { layout } = useCourseLayout(rig);
  const arena = useArena(rig.uuid);
  const { build } = useCourseBuild(rig.uuid);
  const { hash } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const proposed = rig.curriculum.status === "proposed";
  const needsReview = proposed || rig.hasPendingChangeSet;
  const view =
    proposed || /^#(chapter|track)-/.test(hash) ? "list" : parseCourseView(params.get("view"));
  return (
    <>
      <CourseHeader
        rig={rig}
        summary={courseSummary(layout, arena.isSuccess ? arena.data : undefined)}
      />
      <BuildPanel course={rig.uuid} quiet={needsReview} />
      <SiteRequestsLink rig={rig.uuid} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <ExplainWith rig={rig.uuid} bridges={rig.manifest.bridges} />
        {!proposed && (
          <SegmentedControl
            label={copy.view}
            value={view}
            options={[
              { value: "map", label: copy.map, icon: "map" },
              { value: "list", label: copy.list, icon: "list" },
            ]}
            onValueChange={(value) =>
              void navigate(paths.course(rig.uuid, { view: parseCourseView(value) }), {
                replace: true,
              })
            }
          />
        )}
      </div>
      {needsReview && (
        <section className="space-y-2 rounded-xl bg-hl-yellow-soft p-4">
          <Heading level={2}>{proposed ? copy.planReady : copy.changes}</Heading>
          <p>{copy.reviewHint}</p>
          <Button asChild>
            <Link to={paths.coursePlan(rig.uuid)}>{copy.review}</Link>
          </Button>
        </section>
      )}
      {view === "map" ? (
        <FlowMapView rig={rig} quiet={canContinue(build) && !build?.dismissed} />
      ) : (
        <TopicList rig={rig} />
      )}
      <MoreInCourse rig={rig} />
    </>
  );
}
