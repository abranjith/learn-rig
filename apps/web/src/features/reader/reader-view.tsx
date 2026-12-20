import type { NodeDetail } from "@learn-rig/contract";
import { AccentScope, DepthSwitcher, Heading, Skeleton, Text } from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, Navigate, useLocation, useNavigationType, useParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { rigQuery, useArena, useFlags, useNode } from "../../api/queries.js";
import { challengeCount } from "../../copy/challenges.js";
import { depthLabel, lessonTitle } from "../../copy/index.js";
import { lessonCopy } from "../../copy/lesson.js";
import * as paths from "../../routes/paths.js";

import type { AvailableRig } from "../course/types.js";
import { ErrorView } from "../shell/error-view.js";
import { useLessonMode } from "../shell/use-lesson-mode.js";
import { useViewTransitions } from "../shell/use-view-transitions.js";
import { LessonBody } from "./lesson-body.js";
import { depthOptions } from "./lesson-model.js";
import { ReaderBreadcrumb } from "./reader-breadcrumb.js";

/** A boss node's scenarios, each linking to its page in the Arena. */
function BossScenarios({ rig, node }: { rig: string; node: NodeDetail }) {
  const arena = useArena(rig, node.practice.scenario > 0);
  const scenarios = arena.data?.tracks.find(({ boss }) => boss.nodeId === node.id)?.scenarios ?? [];
  return (
    <section className="space-y-2">
      <Text>
        {challengeCount(node.practice.scenario)} ·{" "}
        <Link className="underline" to={paths.challenges(rig, node.id)}>
          {lessonCopy.openChallenges}
        </Link>
      </Text>
      {scenarios.length > 0 && (
        <ul className="space-y-1">
          {scenarios.map((scenario) => (
            <li key={scenario.id}>
              <Link className="underline" to={paths.challenge(rig, scenario.id)}>
                {scenario.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NodeSummary({ rig, node }: { rig: AvailableRig; node: NodeDetail }) {
  const titles = new Map(
    rig.curriculum.tracks.flatMap(({ nodes }) =>
      nodes.map(({ id, title }) => [id, title] as const),
    ),
  );
  const links = [
    { label: lessonCopy.buildsOn, ids: node.prerequisites },
    { label: lessonCopy.leadsTo, ids: node.unlocks },
  ];
  return (
    <div className="space-y-3">
      {node.summary && <Text>{node.summary}</Text>}
      {node.role === "boss" && <BossScenarios rig={rig.uuid} node={node} />}
      {links.map(
        ({ label, ids }) =>
          ids.length > 0 && (
            <section key={label} className="space-y-2">
              <Heading level={2}>{label}</Heading>
              <ul className="space-y-1">
                {ids.map((id) => (
                  <li key={id}>
                    <Link className="underline" to={paths.lesson(rig.uuid, id)}>
                      {titles.get(id) ?? id}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  );
}

function ReaderContent({
  rig,
  node,
  requestedLevel,
}: {
  rig: AvailableRig;
  node: NodeDetail;
  requestedLevel: string | undefined;
}) {
  const mode = useLessonMode();
  const viewTransition = useViewTransitions();
  const flags = useFlags(rig.uuid);
  const location = useLocation();
  const navigation = useNavigationType();
  const level = requestedLevel ?? node.layers[0]?.levelId ?? "L0";
  const summary = node.role === "boss" || node.layers.length === 0;
  const label = depthLabel(rig.manifest.levels, Number(level.slice(1)));
  const shown = useRef(level);
  useEffect(() => {
    const original = document.title;
    document.title = lessonTitle(node.title, summary ? undefined : label);
    return () => {
      document.title = original;
    };
  }, [node.title, label, summary]);
  // Moving to another depth of this topic focuses the title, except on Back and Forward.
  useEffect(() => {
    if (shown.current === level) return;
    shown.current = level;
    if (navigation !== "POP") document.getElementById("lesson-title")?.focus();
  }, [level, navigation]);
  if (node.canonicalId !== node.requestedId) {
    return (
      <Navigate
        replace
        to={{
          pathname: paths.lesson(rig.uuid, node.canonicalId, requestedLevel),
          search: location.search,
          hash: location.hash,
        }}
      />
    );
  }
  const header = (
    <div className="space-y-3">
      <Heading
        id="lesson-title"
        tabIndex={-1}
        level={1}
        className="lr-vt-title font-display text-balance outline-none"
      >
        {node.title}
      </Heading>
      <DepthSwitcher
        label={lessonCopy.depthSwitcher}
        options={depthOptions(rig.manifest.levels, node, level)}
        unwrittenHint={lessonCopy.notWrittenYet}
        renderLink={(option, props) => (
          <Link
            to={paths.lesson(rig.uuid, node.canonicalId, option.id)}
            viewTransition={viewTransition}
            {...props}
          />
        )}
      />
      {node.retired && <Text role="status">{lessonCopy.removedFromTheCourse}</Text>}
    </div>
  );
  return (
    <AccentScope accent={rig.accent}>
      <article className="mx-auto max-w-measure space-y-6">
        <ReaderBreadcrumb rig={rig} node={node} />
        {summary ? (
          <>
            {header}
            <NodeSummary rig={rig} node={node} />
          </>
        ) : (
          <LessonBody
            key={level}
            rig={rig}
            node={node}
            level={level}
            mode={mode}
            header={header}
            flags={flags.data?.filter(({ nodeId }) => nodeId === node.canonicalId)}
          />
        )}
      </article>
    </AccentScope>
  );
}

export function ReaderView() {
  const { course: rig = "", topic: node = "", depth } = useParams();
  const level = depth === undefined ? undefined : `L${depth}`;
  const detail = useQuery(rigQuery(rig));
  const topic = useNode(rig, node);
  const error = detail.error ?? topic.error;
  const unavailable =
    (error instanceof ApiError && error.code === "rig_unavailable") ||
    (detail.data && detail.data.availability !== "available");
  if (unavailable) {
    return (
      <section className="space-y-3">
        <Heading level={1}>{lessonCopy.courseUnavailable}</Heading>
        <Link className="underline" to={paths.course(detail.data?.uuid ?? rig)}>
          {lessonCopy.course}
        </Link>
      </section>
    );
  }
  if (error) {
    return (
      <section className="space-y-3">
        <Heading level={1}>{lessonCopy.lesson}</Heading>
        <ErrorView
          error={error}
          retry={() => {
            if (detail.isError) void detail.refetch();
            if (topic.isError) void topic.refetch();
          }}
        />
      </section>
    );
  }
  if (detail.data?.availability !== "available" || !topic.data)
    return <Skeleton className="h-40" aria-label={lessonCopy.loadingTopic} />;
  if (level !== undefined && !detail.data.manifest.levels.some((l) => l.id === level))
    return <Heading level={1}>{lessonCopy.lessonNotFound}</Heading>;
  return (
    <ReaderContent
      key={`${detail.data.uuid}/${topic.data.canonicalId}`}
      rig={detail.data}
      node={topic.data}
      requestedLevel={level}
    />
  );
}
