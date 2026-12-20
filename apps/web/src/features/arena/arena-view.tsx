import type { ArenaTrack } from "@learn-rig/contract";
import {
  AccentScope,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Heading,
  MasteryBadge,
  Skeleton,
  Text,
} from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { rigQuery, useArena } from "../../api/queries.js";
import { attemptSummary, challengesCopy, courseFlavor, passCount } from "../../copy/challenges.js";
import * as paths from "../../routes/paths.js";
import { OpDialog } from "../jobs/op-dialog.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";

import { ScenarioStatusBadge } from "./scenario-status.js";

function TrackSection({ rig, track }: { rig: AvailableRig; track: ArenaTrack }) {
  return (
    <section
      id={`boss-${track.boss.nodeId}`}
      tabIndex={-1}
      aria-labelledby={`boss-${track.boss.nodeId}-title`}
      className="space-y-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Heading level={2} id={`boss-${track.boss.nodeId}-title`}>
          {track.boss.title}
        </Heading>
        <MasteryBadge state={track.boss.mastery} />
        <Text as="span" size="sm" tone="muted">
          {track.title}
        </Text>
      </div>
      {track.scenarios.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Text tone="muted">{challengesCopy.noChallengesYet}</Text>
          {rig.curriculum.status === "approved" && (
            <OpDialog
              rig={rig}
              op="assess"
              preset={{ what: "scenarios", tracks: [track.trackId] }}
              trigger={<Button variant="outline">{challengesCopy.addChallenges}</Button>}
            />
          )}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {track.scenarios.map((scenario) => (
            <li key={scenario.id}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>
                    <Link
                      className="underline-offset-4 hover:underline"
                      to={paths.challenge(rig.uuid, scenario.id)}
                    >
                      {scenario.title}
                    </Link>
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center gap-3">
                  <ScenarioStatusBadge status={scenario.status} />
                  {scenario.best && (
                    <Text as="span" size="sm">
                      {challengesCopy.best} {scenario.best.score} / {scenario.best.maxScore}
                    </Text>
                  )}
                  <Text as="span" size="sm" tone="muted">
                    {attemptSummary(scenario.attempts, scenario.passPoints, scenario.maxScore)}
                  </Text>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ArenaContent({ rig }: { rig: AvailableRig }) {
  const arena = useArena(rig.uuid);
  const [params] = useSearchParams();
  const boss = params.get("boss");
  const loaded = arena.isSuccess;
  useEffect(() => {
    if (!loaded || !boss) return;
    const section = document.getElementById(`boss-${boss}`);
    section?.scrollIntoView?.({ block: "start" });
    section?.focus();
  }, [loaded, boss]);
  if (arena.isPending)
    return <Skeleton className="h-40" aria-label={challengesCopy.loadingChallenges} />;
  if (arena.isError) return <ErrorView error={arena.error} retry={() => void arena.refetch()} />;
  const { tracks, counts } = arena.data;
  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <Heading level={1}>{challengesCopy.challenges}</Heading>
        <Text>{courseFlavor(arena.data.boss.flavor)}</Text>
        <Text tone="muted">
          {passCount(counts.passed, counts.bosses)} · {rig.title}
        </Text>
      </div>
      {tracks.length === 0 ? (
        <Text>{challengesCopy.empty}</Text>
      ) : (
        tracks.map((track) => <TrackSection key={track.trackId} rig={rig} track={track} />)
      )}
    </section>
  );
}

/** The Arena: every track's boss and its scenarios (FEAT-012). */
export function ArenaView() {
  const { course: rig = "" } = useParams();
  const query = useQuery(rigQuery(rig));
  if (query.isPending)
    return <Skeleton className="h-40" aria-label={challengesCopy.loadingCourse} />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <section className="space-y-3">
          <Heading level={1}>{challengesCopy.courseNotFound}</Heading>
          <Link className="underline" to={paths.home()}>
            {challengesCopy.home}
          </Link>
        </section>
      );
    }
    return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  }
  const detail = query.data;
  if (detail.availability !== "available") {
    return (
      <section className="space-y-3">
        <Heading level={1}>{detail.title}</Heading>
        <Text>{challengesCopy.unavailable}</Text>
        <Link className="underline" to={paths.course(detail.uuid)}>
          {challengesCopy.course}
        </Link>
      </section>
    );
  }
  return (
    <AccentScope accent={detail.accent}>
      <ArenaContent rig={detail} />
    </AccentScope>
  );
}
