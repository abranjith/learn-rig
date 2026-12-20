import { Icon } from "../icons/icon.tsx";

type Day = {
  date: string;
  weekday: number;
  isToday: boolean;
  state: "learned" | "saved" | "missed" | "open" | "upcoming";
};
export interface StreakWeekProps {
  days: readonly Day[];
  labels: {
    week: string;
    narrow: (weekday: number) => string;
    day: (weekday: number, state: Day["state"]) => string;
  };
}
const tone = {
  learned: "bg-hl-coral-soft",
  saved: "bg-hl-sky-soft",
  missed: "bg-surface",
  open: "bg-surface inset-ring-2 inset-ring-fg",
  upcoming: "bg-surface text-fg-muted",
};
export function StreakWeek({ days, labels }: StreakWeekProps) {
  return (
    <ol aria-label={labels.week} data-pattern="streak-week" className="grid grid-cols-7 gap-1">
      {days.map(({ date, weekday, state, isToday }) => (
        <li
          key={date}
          data-state={state}
          aria-current={isToday ? "date" : undefined}
          className={`flex min-h-12 flex-col items-center gap-1 rounded-lg py-1 text-xs ${tone[state]}`}
        >
          <span className="sr-only">{labels.day(weekday, state)}</span>
          <span aria-hidden="true">{labels.narrow(weekday)}</span>
          {(state === "learned" || state === "saved") && (
            <Icon size="sm" name={state === "learned" ? "streak" : "freeze"} />
          )}
        </li>
      ))}
    </ol>
  );
}
