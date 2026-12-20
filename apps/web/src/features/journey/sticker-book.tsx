import type { Profile, RigMastery } from "@learn-rig/contract";
import {
  CodexCard,
  Heading,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Text,
} from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { rigQuery, useMastery } from "../../api/queries.js";
import { gameCopy } from "../../copy/game.js";
import { emptyStickers, mastery, stickerTiers, stickerTitle, terms } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { type AvailableRig, writtenLevels } from "../course/types.js";
import { ErrorView } from "../shell/error-view.js";
import { TierSummary } from "./collection-card.js";
import { stickerCourse } from "./journey-model.js";
import { useSeenTiers } from "./seen-tiers.js";

const marks = {
  bronze: "bg-tier-bronze",
  silver: "bg-tier-silver",
  gold: "bg-tier-gold",
  foil: "bg-tier-foil",
};
const legend = [
  ["bronze", mastery.studied],
  ["silver", mastery.checked],
  ["gold", mastery.retained],
  ["foil", mastery.applied],
] as const;
export function StickerBook({ profile }: { profile: Profile }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const anchor = useRef<HTMLElement>(null);
  useEffect(() => {
    if (hash === "#stickers") anchor.current?.scrollIntoView?.({ behavior: "auto" });
  }, [hash]);
  const courses = profile.rigs.filter((r) => r.availability === "available");
  const uuid = stickerCourse(profile, params.get("course") ?? undefined);
  const selected = courses.find((c) => c.uuid === uuid);
  const change = (id: string) =>
    void navigate(paths.stickers(id), { replace: true, preventScrollReset: true });
  return (
    <section id="stickers" ref={anchor} className="scroll-mt-24 space-y-5">
      <Heading level={2}>{selected ? stickerTitle(selected.title) : gameCopy.stickerBook}</Heading>
      {courses.length > 1 &&
        (courses.length <= 4 ? (
          <div className="overflow-x-auto">
            <SegmentedControl
              label={terms.course}
              value={uuid ?? ""}
              options={courses.map((c) => ({ label: c.title, value: c.uuid }))}
              onValueChange={change}
            />
          </div>
        ) : (
          <Select value={uuid ?? ""} onValueChange={change}>
            <SelectTrigger aria-label={terms.course}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {courses.map((c) => (
                <SelectItem key={c.uuid} value={c.uuid}>
                  {c.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
      {uuid ? (
        <>
          <ul className="flex flex-wrap gap-4 text-sm">
            {legend.map(([tier, word]) => (
              <li key={tier} className="inline-flex items-center gap-2">
                <span className={"size-3 rounded-full " + marks[tier]} />
                {stickerTiers[tier]}: {word.toLowerCase()}
              </li>
            ))}
          </ul>
          <Collection rig={uuid} />
        </>
      ) : (
        <Text>{emptyStickers}</Text>
      )}
    </section>
  );
}
function Collection({ rig }: { rig: string }) {
  const detail = useQuery(rigQuery(rig));
  if (detail.isError) return <ErrorView error={detail.error} />;
  if (detail.isPending) return <Skeleton className="h-40" />;
  if (detail.data.availability !== "available") return <Text>{gameCopy.courseUnavailable}</Text>;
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
      <TierSummary counts={progress.tierCounts} />
      {rig.curriculum.tracks
        .filter((t) => !t.retired)
        .map((track) => {
          const cells = rig.coverage.tracks.find((t) => t.id === track.id)?.nodes;
          return (
            <section key={track.id} className="space-y-3">
              <Heading level={3}>{track.title}</Heading>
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
                              ? paths.challenges(rig.uuid, node.id)
                              : paths.lesson(rig.uuid, node.id, level),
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
