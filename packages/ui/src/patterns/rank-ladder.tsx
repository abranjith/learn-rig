import { RankCharacter, type RankStage } from "./rank-character.tsx";
export interface RankLadderProps {
  ranks: readonly { id: RankStage; fromXp: number }[];
  current: RankStage;
  labels: {
    rankNames: Record<RankStage, string>;
    fromXp: (xp: number) => string;
    youAreHere: string;
  };
}
export function RankLadder({ ranks, current, labels }: RankLadderProps) {
  return (
    <ol
      data-pattern="rank-ladder"
      className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-3"
    >
      {ranks.map(({ id, fromXp }) => (
        <li
          key={id}
          data-character-host=""
          aria-current={id === current ? "step" : undefined}
          className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface p-3 aria-[current=step]:inset-ring-2 aria-[current=step]:inset-ring-fg"
        >
          <RankCharacter stage={id} size="md" motion="hover" />
          <strong>{labels.rankNames[id]}</strong>
          <span className="text-sm text-fg-muted">
            {id === current ? labels.youAreHere : labels.fromXp(fromXp)}
          </span>
        </li>
      ))}
    </ol>
  );
}
