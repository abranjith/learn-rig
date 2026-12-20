import { StreakWeek } from "../../src/index.ts";

const days = (
  ["learned", "saved", "missed", "open", "upcoming", "upcoming", "upcoming"] as const
).map((state, i) => ({ state, date: String(i), weekday: i, isToday: i === 3 }));
const labels = {
  week: "This week",
  narrow: (i: number) => "MTWTFSS".charAt(i),
  day: (i: number, state: string) => `Day ${i} ${state}`,
};

import { render } from "@testing-library/react";
import { expect, it } from "vitest";

it("Show the state of each day this week", () => {
  const view = render(<StreakWeek days={days} labels={labels} />);
  expect(view.getAllByRole("listitem")).toHaveLength(7);
  expect(view.getByRole("listitem", { current: "date" }).textContent).toContain("open");
  for (const [i, d] of days.entries()) expect(view.getByText(labels.day(i, d.state))).toBeTruthy();
  expect(view.container.querySelectorAll("svg")).toHaveLength(2);
});
