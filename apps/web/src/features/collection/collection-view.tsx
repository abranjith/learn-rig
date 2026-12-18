import type { RigMastery } from "@learn-rig/contract";
import { CodexCard, Heading, Skeleton, Text } from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { rigQuery, useMastery } from "../../api/queries.js";
import { arenaPath } from "../arena/paths.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { type AvailableRig, readerPath, writtenLevels } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";
import { TierSummary } from "./collection-card.js";
import { useSeenTiers } from "./seen-tiers.js";

export function CollectionView() {
  const { rig = "" } = useParams();
  const game = useGameChrome();
  return (
    <section className="space-y-5">
      <Link className="underline" to={`/rigs/${encodeURIComponent(rig)}`}>
        Back to rig
      </Link>
      {game ? (
        <Collection rig={rig} />
      ) : (
        <Text>
          The collection is part of the game layer. Turn calm mode off in Settings to see it.
        </Text>
      )}
    </section>
  );
}
function Collection({ rig }: { rig: string }) {
  const detail = useQuery(rigQuery(rig));
  if (detail.isError) return <ErrorView error={detail.error} />;
  if (detail.isPending) return <Skeleton className="h-40" />;
  if (detail.data.availability !== "available") return <Text>Rig unavailable.</Text>;
  return <Progress rig={detail.data} />;
}
function Progress({ rig }: { rig: AvailableRig }) {
  const progress = useMastery(rig.uuid);
  if (progress.isError) return <ErrorView error={progress.error} />;
  if (!progress.data) return <Skeleton className="h-40" />;
  return <Cards key={rig.uuid} rig={rig} progress={progress.data} />;
}
function Cards({ rig, progress }: { rig: AvailableRig; progress: RigMastery }) {
  const upgraded = useSeenTiers(rig.uuid, progress.tiers);
  const navigate = useNavigate();
  return (
    <>
      <Heading level={1}>Collection</Heading>
      <TierSummary counts={progress.tierCounts} />
      {rig.curriculum.tracks
        .filter((t) => !t.retired)
        .map((track) => {
          const cells = rig.coverage.tracks.find((t) => t.id === track.id)?.nodes;
          return (
            <section key={track.id} className="space-y-3">
              <Heading level={2}>{track.title}</Heading>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {track.nodes
                  .filter((n) => !n.retired)
                  .map((node) => {
                    const level = writtenLevels(
                      rig.coverage,
                      cells?.find((c) => c.id === node.id),
                    )[0]?.id;
                    return (
                      <CodexCard
                        key={node.id}
                        title={node.title}
                        summary={node.summary}
                        mastery={progress.nodes[node.id] ?? "unseen"}
                        tier={progress.tiers[node.id] ?? "none"}
                        revealed={progress.revealed[node.id] ?? false}
                        upgraded={upgraded(node.id)}
                        onOpen={() =>
                          void navigate(
                            node.role === "boss"
                              ? arenaPath(rig.uuid, node.id)
                              : readerPath(rig.uuid, node.id, level),
                          )
                        }
                      />
                    );
                  })}
              </div>
            </section>
          );
        })}
    </>
  );
}
