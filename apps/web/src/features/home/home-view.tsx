import type { Profile } from "@learn-rig/contract";
import { Highlight, Skeleton, Text } from "@learn-rig/ui";
import { useState } from "react";
import { Link } from "react-router";
import { useProfile, useRigs, useToday } from "../../api/queries.js";
import { homeCopy } from "../../copy/home.js";
import { dismissHowItWorks, readHowItWorksDismissed } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";
import { ErrorView } from "../shell/error-view.js";
import { ContinueCard, UpToDateCard, type UpToDateLink } from "./continue-card.js";
import { CourseGrid, sortCourses } from "./course-grid.js";
import { GoalsCard } from "./goals-card.js";
import { HowItWorks } from "./how-it-works.js";
import { courseProgress, courseTint, greeting, isFirstRun } from "./models.js";
import { ReviewCard } from "./review-card.js";
import { useAcceptsAccent } from "./tint.js";

/** "You're up to date" links to a course the learner has read in, or to Your courses. */
function upToDateLink(profile: Profile | undefined): UpToDateLink {
  const course = profile?.rigs.find(
    (rig) => rig.availability === "available" && courseProgress(rig).read > 0,
  );
  return course
    ? { to: paths.course(course.uuid), label: homeCopy.openCourse(course.title) }
    : { to: "#your-courses", label: homeCopy.seeYourCourses };
}

/**
 * Home: one clear next step (Continue), then Review and Today's goals, then Your courses. Each
 * part fails on its own: without `/api/today` only Your courses remains. On the first run, until
 * dismissed, How it works takes Continue's place.
 */
export function HomeView() {
  const today = useToday();
  const profile = useProfile();
  const rigs = useRigs();
  const accepts = useAcceptsAccent();
  const suggestion = today.data?.suggestions[0];
  const sorted = sortCourses(rigs.data?.rigs ?? []);
  const index = suggestion ? sorted.findIndex((rig) => rig.uuid === suggestion.rigUuid) : -1;
  const tint = courseTint(sorted[index] ?? { accent: undefined }, Math.max(0, index), accepts);
  const [dismissed, setDismissed] = useState(readHowItWorksDismissed);
  const firstRun = !dismissed && profile.data !== undefined && isFirstRun(profile.data);
  const start = suggestion
    ? paths.lesson(suggestion.rigUuid, suggestion.nodeId, suggestion.level)
    : undefined;
  const continueShown = Boolean(suggestion) || firstRun;
  const due = today.data?.due.total ?? 0;
  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <Text tone="muted">{greeting(new Date().getHours())}</Text>
        <h1 className="font-display text-4xl font-bold text-balance sm:text-5xl">
          {firstRun ? (
            homeCopy.welcome
          ) : (
            <>
              {homeCopy.pickUp} <Highlight>{homeCopy.leftOff.trim()}</Highlight>
            </>
          )}
        </h1>
      </div>
      {today.isPending && (
        <Skeleton className="h-72 rounded-card" aria-label={homeCopy.loadingHome} />
      )}
      {today.isError && <ErrorView error={today.error} retry={() => void today.refetch()} />}
      {today.data && (
        <div className="@container">
          <div className="grid gap-4 @3xl:grid-cols-[2fr_1fr]">
            <div>
              {firstRun ? (
                <HowItWorks
                  start={start}
                  onDismiss={() => {
                    dismissHowItWorks();
                    setDismissed(true);
                  }}
                />
              ) : suggestion ? (
                <ContinueCard suggestion={suggestion} tint={tint} />
              ) : (
                <UpToDateCard link={upToDateLink(profile.data)} />
              )}
            </div>
            <div className="flex flex-col gap-4">
              <ReviewCard due={due} primary={!continueShown} />
              <GoalsCard quests={today.data.quests} />
            </div>
          </div>
        </div>
      )}
      <CourseGrid profile={profile.data} primary={firstRun ? false : undefined} />
      <Text tone="muted">
        {homeCopy.newHere}{" "}
        <Link className="text-accent underline-offset-4 hover:underline" to={paths.words()}>
          {homeCopy.seeWords}
        </Link>
      </Text>
    </div>
  );
}
