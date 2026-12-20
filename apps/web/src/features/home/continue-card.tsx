import type { Today } from "@learn-rig/contract";
import { Button, Card, Icon, Skeleton, Text } from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { rigQuery, useMastery } from "../../api/queries.js";
import { homeCopy } from "../../copy/home.js";
import * as paths from "../../routes/paths.js";
import { useViewTransitions } from "../shell/use-view-transitions.js";
import { type ContinueModel, type CourseTint, continueModel, type Segment } from "./models.js";
import { TintDot } from "./tint.js";

const SEGMENT: Record<Segment, string> = {
  done: "bg-fg",
  next: "bg-hl-yellow ring-1 ring-fg",
  todo: "bg-surface-sunken",
};

/** Where "You're up to date" sends the learner: a course, or Your courses. */
export interface UpToDateLink {
  readonly to: string;
  readonly label: string;
}

export function UpToDateCard({ link }: { link: UpToDateLink }) {
  return (
    <Card className="gap-3 border border-border px-6" data-testid="up-to-date">
      <h2 className="font-display text-2xl font-bold text-balance">{homeCopy.upToDate}</h2>
      <Text tone="muted">{homeCopy.upToDateHint}</Text>
      <div>
        <Button asChild variant="outline">
          <Link to={link.to}>{link.label}</Link>
        </Button>
      </div>
    </Card>
  );
}

function ContinueView({ model, tint }: { model: ContinueModel; tint: CourseTint }) {
  const viewTransition = useViewTransitions();
  return (
    <Card
      className="gap-4 border border-border px-6 shadow-sm motion-base transition-transform motion-safe:hover:-translate-y-0.5 calm:hover:translate-y-0"
      data-testid="continue-card"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
        <TintDot tint={tint} />
        <Link className="font-semibold text-fg hover:underline" to={paths.course(model.courseUuid)}>
          {model.courseTitle}
        </Link>
        <span aria-hidden="true">·</span>
        <span>{model.chapterTitle}</span>
      </div>
      <div className="space-y-2">
        <h2 className="font-display text-3xl font-bold text-balance">{model.topicTitle}</h2>
        {model.topicSummary && <Text className="text-pretty">{model.topicSummary}</Text>}
      </div>
      <div className="space-y-2">
        <div aria-hidden="true" className="flex gap-1" data-testid="chapter-segments">
          {model.segments.map((segment, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional.
              key={index}
              data-segment={segment}
              className={`h-2 flex-1 rounded-full ${SEGMENT[segment]}`}
            />
          ))}
        </div>
        <Text size="sm" tone="muted">
          {homeCopy.chapterProgress(model.chapterTitle, model.done, model.total)}
        </Text>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to={model.target} viewTransition={viewTransition}>
            {homeCopy.continue}
            <Icon name="arrow-right" size="sm" />
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to={paths.course(model.courseUuid)}>{homeCopy.seeCourseMap}</Link>
        </Button>
      </div>
    </Card>
  );
}

/**
 * The next topic with its chapter progress. It reads one course's detail and mastery; while
 * they load it shows a skeleton, and when they fail or the topic left the course it says the
 * learner is up to date, with a link to that course.
 */
export function ContinueCard({
  suggestion,
  tint,
}: {
  suggestion: Today["suggestions"][number];
  tint: CourseTint;
}) {
  const detail = useQuery(rigQuery(suggestion.rigUuid));
  const mastery = useMastery(suggestion.rigUuid);
  if (detail.isPending || mastery.isPending)
    return <Skeleton className="h-72 rounded-card" aria-label={homeCopy.loadingHome} />;
  const model =
    detail.data && mastery.data ? continueModel(suggestion, detail.data, mastery.data) : undefined;
  if (!model)
    return (
      <UpToDateCard
        link={{
          to: paths.course(suggestion.rigUuid),
          label: homeCopy.openCourse(suggestion.rigTitle),
        }}
      />
    );
  return <ContinueView model={model} tint={tint} />;
}
