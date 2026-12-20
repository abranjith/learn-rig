import { RankLadder } from "../../src/index.ts";

const ranks = [
  { id: "seed", fromXp: 0 },
  { id: "sprout", fromXp: 100 },
  { id: "sapling", fromXp: 600 },
  { id: "bloom", fromXp: 1500 },
  { id: "grove", fromXp: 3600 },
] as const;
const labels = {
  rankNames: { seed: "Seed", sprout: "Sprout", sapling: "Sapling", bloom: "Bloom", grove: "Grove" },
  fromXp: (xp: number) => `From ${xp} XP`,
  youAreHere: "You are here",
};

import { render } from "@testing-library/react";
import { expect, it } from "vitest";

it("Compare plant stages", () => {
  const view = render(<RankLadder ranks={ranks} labels={labels} current="seed" />);
  expect(view.getAllByRole("listitem")).toHaveLength(5);
  expect(view.getByRole("listitem", { current: "step" }).textContent).toContain("You are here");
  expect(view.getByText("From 600 XP")).toBeTruthy();
});
