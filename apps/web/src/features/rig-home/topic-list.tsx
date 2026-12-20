import type { RigDetail } from "@learn-rig/contract";
import { Heading, Label, MasteryBadge, Switch, Text } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { useMastery } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import { challengeTitle, chapterTitle, depthLabel, depthState, terms } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";

export type AvailableRig = Extract<RigDetail, { availability: "available" }>;
export type Curriculum = AvailableRig["curriculum"];
export type Coverage = AvailableRig["coverage"];

type CoverageNode = Coverage["tracks"][number]["nodes"][number];

export function writtenLevels(coverage: Coverage, node?: CoverageNode) {
  return coverage.levels.filter(
    ({ id }) => node?.levels[id] === "draft" || node?.levels[id] === "reviewed",
  );
}

export function TopicList({ rig }: { rig: AvailableRig }) {
  const [showRetired, setShowRetired] = useState(false);
  const { hash } = useLocation();
  const { data: mastery } = useMastery(rig.uuid);
  useEffect(() => {
    if (hash.startsWith("#track-")) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Switch id="show-retired" checked={showRetired} onCheckedChange={setShowRetired} />
        <Label htmlFor="show-retired">{courseCopy.showRemovedTopics}</Label>
      </div>
      {rig.curriculum.tracks
        .filter((track) => showRetired || !track.retired)
        .map((track) => {
          const covered = rig.coverage.tracks.find(({ id }) => id === track.id)?.nodes;
          return (
            <section key={track.id} id={`track-${track.id}`} className="space-y-2">
              <Heading level={2}>{chapterTitle(track.title)}</Heading>
              <ul className="divide-y divide-border">
                {track.nodes
                  .filter((node) => showRetired || !node.retired)
                  .map((node) => {
                    const cells = covered?.find(({ id }) => id === node.id);
                    const level =
                      node.role === "boss" ? undefined : writtenLevels(rig.coverage, cells)[0]?.id;
                    return (
                      <li key={node.id} className="space-y-2 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            className="font-semibold underline"
                            to={
                              node.role === "boss"
                                ? paths.challenges(rig.uuid, node.id)
                                : paths.lesson(rig.uuid, node.id, level)
                            }
                          >
                            {node.role === "boss" ? challengeTitle(node.title) : node.title}
                          </Link>
                          <MasteryBadge state={mastery?.nodes[node.id] ?? "unseen"} />

                          {(node.retired || track.retired) && (
                            <Text>{terms.removedFromCourse}</Text>
                          )}
                        </div>
                        {node.summary && <Text tone="muted">{node.summary}</Text>}
                        <div className="flex flex-wrap gap-2">
                          {node.role !== "boss" &&
                            rig.manifest.levels.map(({ id }, index) => {
                              const state = cells?.levels[id];
                              return (
                                <Text key={id} size="sm">
                                  {depthLabel(rig.manifest.levels, index)} · {depthState(state)}
                                </Text>
                              );
                            })}
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </section>
          );
        })}
    </div>
  );
}
