import type { NodeDetail } from "@learn-rig/contract";
import { AccentScope, Heading, Skeleton, Text, useTheme } from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigationType, useParams } from "react-router";
import { ApiError } from "../../api/client.js";
import { rigQuery, useArena, useFlags, useNode } from "../../api/queries.js";
import { challengeCount } from "../../copy/challenges.js";
import { depthLabel, lessonTitle } from "../../copy/index.js";
import { lessonCopy } from "../../copy/lesson.js";
import { readReaderMode, writeReaderMode } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";

import { BridgeSelect } from "../rig-home/bridge-select.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";
import { focusLevel } from "./focus-level.js";
import { LevelSection } from "./level-section.js";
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
    { label: lessonCopy.prerequisites, ids: node.prerequisites },
    { label: lessonCopy.unlocks, ids: node.unlocks },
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
  const [mode, setMode] = useState(readReaderMode);
  const flags = useFlags(rig.uuid);
  const location = useLocation();
  const navigation = useNavigationType();
  const { calm } = useTheme();
  const level = requestedLevel ?? node.layers[0]?.levelId ?? "L0";
  const summary = node.role === "boss" || node.layers.length === 0;
  const label = depthLabel(rig.manifest.levels, Number(level.slice(1)));
  const index = rig.manifest.levels.findIndex(({ id }) => id === level);
  const stack = summary
    ? []
    : [
        ...rig.manifest.levels
          .slice(0, Math.max(index, 0))
          .filter(({ id }) => node.layers.some(({ levelId }) => levelId === id))
          .map(({ id }) => id),
        level,
      ];
  const focus = stack.length > 1 && (navigation !== "POP" || location.key === "default");
  useEffect(() => {
    const original = document.title;
    document.title = lessonTitle(node.title, summary ? undefined : label);
    return () => {
      document.title = original;
    };
  }, [node.title, label, summary]);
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
  return (
    <AccentScope accent={rig.accent}>
      <article className="mx-auto max-w-measure space-y-6">
        <div className="space-y-2">
          <ReaderBreadcrumb
            rig={rig}
            node={node}
            levels={stack}
            current={level}
            onLevel={(target) => focusLevel(target, calm)}
          />
          <Heading level={1}>{node.title}</Heading>
          <Text tone="muted">{node.track.title}</Text>
          {node.retired && <Text role="status">{lessonCopy.removedFromTheCourse}</Text>}
          <BridgeSelect rig={rig.uuid} bridges={rig.manifest.bridges} />
        </div>
        {summary ? (
          <NodeSummary rig={rig} node={node} />
        ) : (
          stack.map((id) => (
            <LevelSection
              key={id}
              rig={rig}
              node={node}
              level={id}
              mode={mode}
              current={id === level}
              flags={flags.data?.filter(({ nodeId }) => nodeId === node.canonicalId)}
              focusKey={focus && id === level ? location.key : undefined}
              onModeChange={(value) => {
                setMode(value);
                writeReaderMode(value);
              }}
            />
          ))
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
