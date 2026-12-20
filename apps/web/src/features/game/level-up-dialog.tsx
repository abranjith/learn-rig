import { Button, Heading, Icon, ModalDialog, RankCharacter, Text } from "@learn-rig/ui";
import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router";
import * as copy from "../../copy/game.js";
import { journey } from "../../routes/paths.js";
import type { levelUpMoment } from "../journey/journey-model.js";
import { useViewTransitions } from "../shell/use-view-transitions.js";

type Moment = NonNullable<ReturnType<typeof levelUpMoment>>;
function Growth({ moment }: { moment: Moment }) {
  const old = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLDivElement>(null);
  const motion = useViewTransitions();
  const grow = motion && moment.rankChanged;
  useLayoutEffect(() => {
    const before = old.current,
      after = current.current;
    if (!grow || !before?.animate || !after) return;
    const tokens = getComputedStyle(after);
    const duration = Number.parseFloat(tokens.getPropertyValue("--lr-duration-slow")) || 0;
    const easing = tokens.getPropertyValue("--lr-ease-emphasized").trim() || "linear";
    const frames = [
      { transform: "scale(0.3)", opacity: 0 },
      { transform: "scale(1)", opacity: 1 },
    ];
    const shrink = before.animate(frames, { duration, easing, direction: "reverse" });
    const expand = after.animate(frames, { duration, easing, delay: duration, fill: "backwards" });
    return () => {
      shrink?.cancel();
      expand?.cancel();
    };
  }, [grow]);
  return (
    <div className="relative mx-auto w-fit">
      {grow && (
        <div ref={old} className="absolute inset-0 opacity-0">
          <RankCharacter stage={moment.rankFrom} size="lg" motion="still" />
        </div>
      )}
      <div ref={current} className={moment.rankChanged ? undefined : "animate-pop"}>
        <RankCharacter stage={moment.rankTo} size="lg" motion="auto" />
      </div>
      {grow && <span aria-hidden="true" className="lr-sparkles lr-after-growth" />}
    </div>
  );
}
export function LevelUpDialog({
  moment,
  remaining,
  onDismiss,
}: {
  moment: Moment;
  remaining: number;
  onDismiss: () => void;
}) {
  const { to, rankChanged, rankFrom, rankTo } = moment;
  const title = rankChanged
    ? copy.rankGrew(copy.rankNames[rankFrom], copy.rankNames[rankTo])
    : copy.reachedLevel(to);
  const panel = useRef<HTMLDivElement>(null);
  function close() {
    panel.current?.closest("dialog")?.close();
    onDismiss();
  }
  return (
    <ModalDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      label={title}
      className="w-full max-w-md"
    >
      <div ref={panel} className="space-y-5 p-8 text-center">
        <Text tone="muted" className="flex items-center justify-center gap-2">
          <Icon name="party-popper" />
          {copy.levelUpEyebrow(to)}
        </Text>
        <Growth moment={moment} />
        <Heading level={2}>{title}</Heading>
        <Text>
          {rankChanged ? copy.reachedLevel(to) + "." : copy.toNextLevel(remaining, to + 1)}
        </Text>
        <div className="flex flex-wrap justify-center gap-3">
          <Button onClick={close}>{copy.keepGoing}</Button>
          <Button asChild variant="outline">
            <Link to={journey()} onClick={close}>
              {copy.seeYourJourney}
            </Link>
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
