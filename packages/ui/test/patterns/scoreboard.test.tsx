import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Scoreboard } from "../../src/index.ts";

const items = [
  { id: "best", label: "Your best", value: "4 of 5" },
  { id: "last", label: "Last time", value: "None yet" },
  { id: "round", label: "This round", value: "5 of 5", emphasis: "new-best" as const },
];

afterEach(cleanup);

describe("Scoreboard", () => {
  it("names the board and pairs each label with its value in a description list", () => {
    render(<Scoreboard label="Scores" items={items} />);
    const board = screen.getByRole("region", { name: "Scores" });
    const list = board.querySelector("dl");
    expect(list?.getAttribute("data-pattern")).toBe("scoreboard");
    expect(
      within(board)
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toEqual(["Your best", "Last time", "This round"]);
    expect(
      within(board)
        .getAllByRole("definition")
        .map((value) => value.textContent),
    ).toEqual(["4 of 5", "None yet", "5 of 5"]);
  });

  it("marks only a new best with the mint tile and a single pulse", () => {
    render(<Scoreboard label="Scores" items={items} />);
    const round = document.querySelector('[data-score="round"]') as HTMLElement;
    expect(round.dataset.emphasis).toBe("new-best");
    expect(round.className).toContain("bg-hl-mint-soft");
    expect(round.className).toContain("animate-pulse-once");
    const best = document.querySelector('[data-score="best"]') as HTMLElement;
    expect(best.dataset.emphasis).toBeUndefined();
    expect(best.className).not.toContain("animate-pulse-once");
  });

  it("renders an empty board without failing", () => {
    render(<Scoreboard label="Scores" items={[]} />);
    expect(screen.getByRole("region", { name: "Scores" }).querySelectorAll("dt")).toHaveLength(0);
  });
});
