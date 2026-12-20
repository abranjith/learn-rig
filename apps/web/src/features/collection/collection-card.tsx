import type { TierCounts } from "@learn-rig/contract";
import { Heading, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { useMastery } from "../../api/queries.js";
import { gameCopy, stickerTotal, tierCounts } from "../../copy/game.js";
import * as paths from "../../routes/paths.js";
import { useGameChrome } from "../game/use-game-chrome.js";

export function TierSummary({ counts: c }: { counts: TierCounts }) {
  const collected = c.bronze + c.silver + c.gold + c.foil;
  return (
    <>
      <Text>{stickerTotal(collected, collected + c.none)}</Text>
      <Text tone="muted">{tierCounts(c.bronze, c.silver, c.gold, c.foil)}</Text>
    </>
  );
}
export function CollectionCard({ rig }: { rig: string }) {
  const game = useGameChrome();
  const { data } = useMastery(rig);
  if (!game || !data) return null;
  return (
    <section className="space-y-2 rounded-lg border border-border p-4">
      <Heading level={2}>
        <Link className="underline" to={paths.stickers(rig)}>
          {gameCopy.stickerBook}
        </Link>
      </Heading>
      <TierSummary counts={data.tierCounts} />
    </section>
  );
}
