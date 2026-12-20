import type { TierCounts } from "@learn-rig/contract";
import { Text } from "@learn-rig/ui";
import { stickerTotal, tierCounts } from "../../copy/game.js";

export function TierSummary({ counts: c }: { counts: TierCounts }) {
  const collected = c.bronze + c.silver + c.gold + c.foil;
  return (
    <>
      <Text>{stickerTotal(collected, collected + c.none)}</Text>
      <Text tone="muted">{tierCounts(c.bronze, c.silver, c.gold, c.foil)}</Text>
    </>
  );
}
