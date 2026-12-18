import type { RigDetail } from "@learn-rig/contract";
import { Badge, type BadgeTone, Heading, Label, MasteryBadge, Switch, Text } from "@learn-rig/ui";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { useMastery } from "../../api/queries.js";
import { arenaPath } from "../arena/paths.js";

export type AvailableRig = Extract<RigDetail, { availability: "available" }>;
export type Curriculum = AvailableRig["curriculum"];
export type Coverage = AvailableRig["coverage"];

type CoverageNode = Coverage["tracks"][number]["nodes"][number];

export function writtenLevels(coverage: Coverage, node?: CoverageNode) {
  return coverage.levels.filter(
    ({ id }) => node?.levels[id] === "draft" || node?.levels[id] === "reviewed",
  );
}

export function readerPath(rig: string, node: string, level?: string) {
  return `/rigs/${encodeURIComponent(rig)}/nodes/${encodeURIComponent(node)}${level ? `/${encodeURIComponent(level)}` : ""}`;
}

const tones: Record<string, BadgeTone> = { reviewed: "success", draft: "warning" };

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
        <Label htmlFor="show-retired">Show retired</Label>
      </div>
      {rig.curriculum.tracks
        .filter((track) => showRetired || !track.retired)
        .map((track) => {
          const covered = rig.coverage.tracks.find(({ id }) => id === track.id)?.nodes;
          return (
            <section key={track.id} id={`track-${track.id}`} className="space-y-2">
              <Heading level={2}>{track.title}</Heading>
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
                                ? arenaPath(rig.uuid, node.id)
                                : readerPath(rig.uuid, node.id, level)
                            }
                          >
                            {node.title}
                          </Link>
                          <MasteryBadge state={mastery?.nodes[node.id] ?? "unseen"} />
                          {node.role !== "concept" && <Badge>{node.role}</Badge>}
                          {(node.retired || track.retired) && <Badge>Retired</Badge>}
                        </div>
                        {node.summary && <Text tone="muted">{node.summary}</Text>}
                        <div className="flex flex-wrap gap-2">
                          {rig.coverage.levels.map(({ id }) => {
                            const state = cells?.levels[id] ?? "n/a";
                            return (
                              <Badge key={id} tone={tones[state] ?? "neutral"}>
                                {id} · {state}
                              </Badge>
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
