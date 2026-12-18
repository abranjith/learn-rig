import type { TierCounts } from "@learn-rig/contract";
import { Heading, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { useMastery } from "../../api/queries.js";
import { useGameChrome } from "../game/use-game-chrome.js";

export function TierSummary({ counts: c }: { counts: TierCounts }) {
  const collected = c.bronze + c.silver + c.gold + c.foil;
  return (
    <>
      <Text>
        {collected} of {collected + c.none} collected
      </Text>
      <Text tone="muted">
        Bronze {c.bronze} · Silver {c.silver} · Gold {c.gold} · Foil {c.foil}
      </Text>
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
        <Link className="underline" to={`/rigs/${rig}/collection`}>
          Collection
        </Link>
      </Heading>
      <TierSummary counts={data.tierCounts} />
    </section>
  );
}
