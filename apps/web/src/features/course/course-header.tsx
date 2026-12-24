import { Button, Heading, Highlight, Icon, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { courseCopy as copy } from "../../copy/course.js";
import { planCopy } from "../../copy/plan.js";
import { terms } from "../../copy/terms.js";
import * as paths from "../../routes/paths.js";
import type { courseSummary } from "./models.js";
import type { AvailableRig } from "./types.js";
export function CourseHeader({
  rig,
  summary,
}: {
  rig: AvailableRig;
  summary: ReturnType<typeof courseSummary>;
}) {
  const { mentor, goal } = rig.manifest;
  const [count, ...progress] = copy.topicsRead(summary.topicsRead, summary.topicsTotal).split(" ");
  const { challenges } = summary;
  return (
    <header className="flex flex-wrap justify-between gap-5">
      <div className="min-w-0 flex-[1_1_30rem] space-y-3">
        <Heading level={1} className="lr-vt-title text-balance wrap-anywhere">
          <Highlight>{rig.title}</Highlight>
        </Heading>
        {goal && (
          <Text tone="muted" size="reading">
            {goal}
          </Text>
        )}
        <div className="flex items-center gap-2 text-sm">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-hl-lilac-soft font-bold"
          >
            {mentor.name[0]}
          </span>
          <strong className="shrink-0">
            {terms.coach} {mentor.name}
          </strong>
          <span className="line-clamp-2 text-fg-muted" title={mentor.voice}>
            {mentor.voice}
          </span>
        </div>
      </div>
      <div className="space-y-1">
        <p>
          <strong className="font-display text-4xl">{count}</strong> {progress.join(" ")}
        </p>
        {challenges && (
          <p className="text-sm text-fg-muted">
            {copy.passed(challenges.passed, challenges.total)}
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link to={paths.coursePlan(rig.uuid)}>
              <Icon name="list" />
              {planCopy.viewPlan}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to={paths.courseTools(rig.uuid)}>
              <Icon name="wrench" />
              {copy.tools}
            </Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
