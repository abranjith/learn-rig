import type { ScenarioDetail } from "@learn-rig/contract";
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
  Text,
} from "@learn-rig/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { invalidateArena, rigQuery, useScenario, useSubmission } from "../../api/queries.js";
import { challengesCopy, coachChecklist, passMark } from "../../copy/challenges.js";
import * as paths from "../../routes/paths.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";
import { AnswerForm } from "./answer-form.js";
import { type ArenaContext, AttemptView } from "./attempt-view.js";

const NEW = "new";
const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const STATE_LABELS = {
  grading: challengesCopy.checkingYourAnswer,
  failed: challengesCopy.failed,
  final: challengesCopy.complete,
  awaiting_followup: challengesCopy.followUpQuestions,
} as const;

function ScenarioHeader({ rig, scenario }: { rig: AvailableRig; scenario: ScenarioDetail }) {
  const track = rig.curriculum.tracks.find(({ id }) => id === scenario.trackId);
  const boss = track?.nodes.find(({ id }) => id === scenario.nodeId);
  const paragraphs = scenario.prompt.split(/\n\s*\n/).filter((part) => part.trim() !== "");
  return (
    <header className="space-y-4">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to={paths.course(rig.uuid)}>{rig.title}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to={paths.challenges(rig.uuid, scenario.nodeId)}>
                {track?.title ?? scenario.trackId} · {boss?.title ?? scenario.nodeId}
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{scenario.title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <Heading level={1}>{scenario.title}</Heading>
      {scenario.retired && <Text role="note">{challengesCopy.removed}</Text>}
      <div className="space-y-2">
        {paragraphs.map((text) => (
          <Text key={text}>{text}</Text>
        ))}
      </div>
      <section className="space-y-2">
        <Heading level={2}>{coachChecklist(rig.manifest.mentor.name)}</Heading>
        <ul className="space-y-2">
          {scenario.dimensions.map((dimension) => {
            const properties = scenario.rubric?.dimensions.find(
              ({ id }) => id === dimension.id,
            )?.properties;
            return (
              <li key={dimension.id}>
                <Text as="span" className="font-medium">
                  {dimension.label}
                </Text>{" "}
                <Text as="span" size="sm" tone="muted">
                  ({dimension.maxScore} {dimension.maxScore === 1 ? "point" : "points"})
                </Text>
                {properties && (
                  <ul className="list-disc pl-5">
                    {properties.map((property) => (
                      <li key={property.id}>
                        <Text as="span" size="sm">
                          {property.text} ({property.points})
                        </Text>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        <Text size="sm" tone="muted">
          {passMark(scenario.passPoints, scenario.maxScore)}
        </Text>
      </section>
    </header>
  );
}

function AttemptHistory({ rig, scenario }: { rig: string; scenario: ScenarioDetail }) {
  if (scenario.attempts.length === 0) return null;
  return (
    <section className="space-y-2">
      <Heading level={2}>{challengesCopy.yourAttempts}</Heading>
      <ul className="space-y-1">
        {[...scenario.attempts].reverse().map((attempt) => (
          <li key={attempt.id} className="flex flex-wrap items-center gap-2 text-sm">
            <Link
              className="text-accent underline"
              to={paths.challenge(rig, scenario.id, attempt.id)}
            >
              {date.format(attempt.createdAt)}
            </Link>
            <span>{STATE_LABELS[attempt.state]}</span>
            {attempt.score !== undefined && (
              <span>
                · {attempt.score} / {attempt.maxScore} ·{" "}
                {attempt.passed ? challengesCopy.passed : challengesCopy.notPassedYet}
              </span>
            )}
            {!attempt.current && (
              <span className="text-fg-muted">{challengesCopy.olderVersion}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ScenarioContent({ rig, id }: { rig: AvailableRig; id: string }) {
  const scenario = useScenario(rig.uuid, id);
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const requested = params.get("attempt");
  const attempts = scenario.data?.attempts ?? [];
  const latestOpen = [...attempts].reverse().find(({ state }) => state !== "final");
  const attemptId =
    requested === NEW
      ? undefined
      : requested !== null && /^\d+$/.test(requested)
        ? Number(requested)
        : latestOpen?.id;
  const submission = useSubmission(rig.uuid, attemptId);
  const state = submission.data?.state;
  const previous = useRef(state);
  useEffect(() => {
    // A grade landed (or failed) while we watched: refresh what it changes.
    if (previous.current === "grading" && state !== undefined && state !== "grading") {
      void invalidateArena(client, rig.uuid, id);
    }
    previous.current = state;
  }, [state, client, rig.uuid, id]);

  if (scenario.isPending)
    return <Skeleton className="h-40" aria-label={challengesCopy.loadingChallenge} />;
  if (scenario.isError) {
    if (scenario.error instanceof ApiError && scenario.error.status === 404) {
      return (
        <section className="space-y-3">
          <Heading level={1}>{challengesCopy.challengeNotFound}</Heading>
          <Link className="underline" to={paths.challenges(rig.uuid)}>
            {challengesCopy.challenges}
          </Link>
        </section>
      );
    }
    return <ErrorView error={scenario.error} retry={() => void scenario.refetch()} />;
  }
  const detail = scenario.data;
  const context: ArenaContext = {
    rig: rig.uuid,
    mentor: rig.manifest.mentor.name,
    noun: rig.manifest.boss.noun ?? "design",
    scenario: detail,
  };
  const select = (attempt: number | typeof NEW) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("attempt", String(attempt));
      return next;
    });
  let body: React.ReactNode;
  if (attemptId === undefined) {
    body = detail.retired ? null : (
      <AnswerForm
        key={`${detail.id}:${detail.contentHash}`}
        rig={rig.uuid}
        scenario={detail}
        onSubmitted={select}
      />
    );
  } else if (submission.isPending) {
    body = <Skeleton className="h-40" aria-label={challengesCopy.loadingAttempt} />;
  } else if (submission.isError) {
    body = <ErrorView error={submission.error} retry={() => void submission.refetch()} />;
  } else {
    body = (
      <AttemptView
        context={context}
        submission={submission.data}
        onNewAttempt={() => select(NEW)}
      />
    );
  }
  return (
    <section className="space-y-8">
      <ScenarioHeader rig={rig} scenario={detail} />
      {body}
      <AttemptHistory rig={rig.uuid} scenario={detail} />
    </section>
  );
}

/** A boss scenario: answer it, read the mentor's grade, answer follow-ups (FEAT-012). */
export function ScenarioView() {
  const { course: rig = "", id: scenario = "" } = useParams();
  const query = useQuery(rigQuery(rig));
  if (query.isPending)
    return <Skeleton className="h-40" aria-label={challengesCopy.loadingCourse} />;
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  const detail = query.data;
  if (detail.availability !== "available") {
    return <Text>{challengesCopy.unavailable}</Text>;
  }
  return (
    <AccentScope accent={detail.accent}>
      <ScenarioContent rig={detail} id={scenario} />
    </AccentScope>
  );
}
