import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COLLECTION_TIERS,
  CodexCard,
  type CodexTier,
  ComboMeter,
  clampMultiplier,
  DEFAULT_CODEX_LABELS,
  DEFAULT_MASTERY_LABELS,
  MASTERY_STATES,
  MasteryBadge,
  type Quest,
  QuestList,
  StreakBadge,
  XpCounter,
} from "../../src/index.ts";

afterEach(cleanup);

describe("MasteryBadge", () => {
  it.each(MASTERY_STATES)("renders %s with its label and mastery dot", (state) => {
    const { container } = render(<MasteryBadge state={state} />);
    expect(screen.getByText(DEFAULT_MASTERY_LABELS[state])).toBeTruthy();
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot?.className).toContain(`bg-mastery-${state}`);
    // The label text is in fg; the mastery color is only the dot.
    expect(container.firstElementChild?.className).toContain("text-fg");
    expect(container.firstElementChild?.className).not.toContain("text-mastery");
  });

  it("uses custom labels", () => {
    render(<MasteryBadge state="checked" labels={{ checked: "Geprüft" }} />);
    expect(screen.getByText("Geprüft")).toBeTruthy();
  });
});

const TIERS: readonly CodexTier[] = ["none", ...COLLECTION_TIERS];

describe("CodexCard", () => {
  it.each(TIERS)("renders the %s tier label and ring", (tier) => {
    const { container } = render(
      <CodexCard title="Queues" tier={tier} mastery="studied" revealed />,
    );
    expect(screen.getByText(DEFAULT_CODEX_LABELS.tiers[tier])).toBeTruthy();
    const card = container.querySelector('[data-pattern="codex-card"]');
    expect(card?.getAttribute("data-tier")).toBe(tier);
    expect(card?.className).toContain(tier === "none" ? "border-border" : `border-tier-${tier}`);
    expect(screen.getByText("Read")).toBeTruthy();
  });

  it("adds the sheen only to foil cards", () => {
    const { container, rerender } = render(
      <CodexCard title="Queues" tier="foil" mastery="applied" revealed />,
    );
    const sheen = container.querySelector('[data-part="sheen"]');
    expect(sheen?.className).toContain("animate-sheen");
    expect(sheen?.className).toContain("from-tier-foil");
    expect(sheen?.className).toContain("via-tier-foil-2");
    rerender(<CodexCard title="Queues" tier="gold" mastery="applied" revealed />);
    expect(container.querySelector('[data-part="sheen"]')).toBeNull();
  });

  it("shows the summary when given", () => {
    render(
      <CodexCard title="Queues" summary="Hold messages" tier="none" mastery="unseen" revealed />,
    );
    expect(screen.getByText("Hold messages")).toBeTruthy();
  });

  it("never renders a fogged card's title or summary", () => {
    const { container } = render(
      <CodexCard
        title="Secret concept"
        summary="Secret summary"
        tier="foil"
        mastery="applied"
        revealed={false}
        onOpen={() => undefined}
      />,
    );
    expect(container.textContent).not.toContain("Secret");
    expect(container.textContent).toContain("Hidden topic");
    const button = screen.getByRole("button");
    expect(button.textContent).not.toContain("Secret");
    expect(screen.queryByRole("button", { name: /Secret/ })).toBeNull();
    const card = container.querySelector('[data-pattern="codex-card"]');
    expect(card?.getAttribute("data-revealed")).toBe("false");
    expect(card?.getAttribute("data-tier")).toBeNull();
    expect(container.querySelector('[data-part="sheen"]')).toBeNull();
    expect(container.innerHTML).not.toContain("Secret");
  });

  it("is a button with onOpen and a plain block without", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { rerender } = render(
      <CodexCard title="Queues" tier="gold" mastery="checked" revealed onOpen={onOpen} />,
    );
    const button = screen.getByRole("button", { name: /Queues/ });
    expect(button.getAttribute("type")).toBe("button");
    await user.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    button.focus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(2);
    rerender(<CodexCard title="Queues" tier="gold" mastery="checked" revealed />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("uses custom labels", () => {
    render(
      <CodexCard
        title="x"
        tier="gold"
        mastery="unseen"
        revealed={false}
        labels={{ undiscovered: "Unbekannt" }}
      />,
    );
    expect(screen.getByText("Unbekannt")).toBeTruthy();
  });
});

describe("XpCounter", () => {
  it("formats the total with grouping", () => {
    render(<XpCounter value={12345} locale="en-US" />);
    expect(screen.getByText("12,345 XP")).toBeTruthy();
  });

  it("pops and announces a positive delta", () => {
    const { container } = render(<XpCounter value={1200} delta={1000} locale="en-US" />);
    const delta = container.querySelector('[data-part="delta"]');
    expect(delta?.textContent).toBe("+1,000");
    expect(delta?.className).toContain("animate-pop");
    const live = container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe("+1,000 XP");
  });

  it.each([undefined, 0, -5])("shows no delta for %s, keeping an empty live region", (delta) => {
    const { container } = render(<XpCounter value={10} delta={delta} />);
    expect(container.querySelector('[data-part="delta"]')).toBeNull();
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("");
  });
});

describe("StreakBadge", () => {
  it("renders held and empty freeze slots with text", () => {
    const { container } = render(<StreakBadge days={12} freezes={1} />);
    expect(screen.getByText("12-day streak")).toBeTruthy();
    expect(screen.getByText("1 streak saver")).toBeTruthy();
    expect(container.querySelectorAll('[data-slot="held"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="empty"]')).toHaveLength(1);
  });

  it.each([
    [0, "You have no streak savers yet"],
    [2, "2 streak savers"],
  ] as const)("describes %s freezes", (freezes, label) => {
    render(<StreakBadge days={1} freezes={freezes} />);
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText("1-day streak")).toBeTruthy();
  });

  it("caps held freezes at maxFreezes", () => {
    const { container } = render(<StreakBadge days={3} freezes={2} maxFreezes={1} />);
    expect(container.querySelectorAll("[data-slot]")).toHaveLength(1);
    expect(screen.getByText("1 streak saver")).toBeTruthy();
  });

  it("warns when the streak is at risk", () => {
    const { container, rerender } = render(<StreakBadge days={3} freezes={0} atRisk />);
    expect(screen.getByText("Streak at risk today")).toBeTruthy();
    expect(container.firstElementChild?.getAttribute("data-at-risk")).toBe("true");
    rerender(<StreakBadge days={3} freezes={0} />);
    expect(screen.queryByText("Streak at risk today")).toBeNull();
  });
});

const QUESTS: readonly Quest[] = [
  { id: "q1", title: "Answer 5 follow-ups", progress: 3, target: 5, done: false, xp: 20 },
  { id: "q2", title: "Finish a layer", progress: 1, target: 1, done: true, xp: 50 },
];

describe("QuestList", () => {
  it("sets progressbar values and marks done quests", () => {
    const { container } = render(<QuestList quests={QUESTS} />);
    const first = screen.getByRole("progressbar", { name: "Answer 5 follow-ups" });
    expect(first.getAttribute("aria-valuenow")).toBe("3");
    expect(first.getAttribute("aria-valuemax")).toBe("5");
    expect(screen.getByText("3/5")).toBeTruthy();
    const done = container.querySelector('[data-quest="q2"]');
    expect(done?.getAttribute("data-done")).toBe("true");
    expect(done?.textContent).toContain("Done");
    expect(container.querySelector('[data-quest="q1"]')?.getAttribute("data-done")).toBeNull();
    expect(screen.getByText("+20 XP")).toBeTruthy();
    expect(screen.getByText("+50 XP")).toBeTruthy();
  });

  it("clamps out-of-range progress and a zero target", () => {
    render(
      <QuestList
        quests={[{ id: "q", title: "Odd", progress: 9, target: 0, done: false, xp: 1 }]}
      />,
    );
    const bar = screen.getByRole("progressbar", { name: "Odd" });
    expect(bar.getAttribute("aria-valuemax")).toBe("1");
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
  });

  it("shows an empty state", () => {
    render(<QuestList quests={[]} />);
    expect(screen.getByText("No goals right now.")).toBeTruthy();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("clampMultiplier", () => {
  it.each([
    [0, 3, 1],
    [-2, 3, 1],
    [1, 3, 1],
    [2, 3, 2],
    [2.7, 3, 2],
    [5, 3, 3],
    [Number.NaN, 3, 1],
    [Number.POSITIVE_INFINITY, 3, 3],
    [4, 0, 1],
  ])("clamps %s with max %s to %s", (multiplier, max, expected) => {
    expect(clampMultiplier(multiplier, max)).toBe(expected);
  });
});

describe("ComboMeter", () => {
  it("clamps 0 to 1 and 5 to 3", () => {
    const { container, rerender } = render(<ComboMeter multiplier={0} hits={0} />);
    expect(screen.getByText("×1")).toBeTruthy();
    rerender(<ComboMeter multiplier={5} hits={9} />);
    expect(screen.getByText("×3")).toBeTruthy();
    expect(container.querySelectorAll('[data-filled="true"]')).toHaveLength(3);
    expect(screen.getByText("9 in a row")).toBeTruthy();
  });

  it("renders max segments with the filled count", () => {
    const { container } = render(<ComboMeter multiplier={2} max={4} hits={1} />);
    expect(container.querySelectorAll("[data-filled]")).toHaveLength(4);
    expect(container.querySelectorAll('[data-filled="true"]')).toHaveLength(2);
    expect(screen.getByText("1 in a row")).toBeTruthy();
  });

  it("pulses only when the multiplier rises", () => {
    const { container, rerender } = render(<ComboMeter multiplier={1} hits={1} />);
    const part = () => container.querySelector('[data-part="multiplier"]');
    expect(part()?.className).not.toContain("animate-pulse-once");
    act(() => rerender(<ComboMeter multiplier={2} hits={2} />));
    expect(part()?.className).toContain("animate-pulse-once");
    const pulsed = part();
    act(() => rerender(<ComboMeter multiplier={1} hits={0} />));
    // A drop keeps the same element (no new pulse).
    expect(part()).toBe(pulsed);
    act(() => rerender(<ComboMeter multiplier={3} hits={3} />));
    expect(part()).not.toBe(pulsed);
  });
});
it("pulses only newly completed quests", () => {
  const { container, rerender } = render(<QuestList quests={QUESTS} />);
  expect(container.querySelector(".animate-pulse-once")).toBeNull();
  rerender(<QuestList quests={QUESTS.map((q) => ({ ...q, done: true }))} />);
  expect(container.querySelectorAll(".animate-pulse-once")).toHaveLength(
    QUESTS.filter((q) => !q.done).length,
  );
});
it("labels a tier increase", () => {
  render(<CodexCard title="Topic" tier="silver" revealed mastery="checked" upgraded />);
  expect(screen.getByText("New tier")).toBeTruthy();
});

import { readUiFile } from "../support/theme-css.ts";

it("limits foil to two passes", () => {
  expect(readUiFile("src/styles.css")).toMatch(/--animate-sheen:[^;]+ 2;/);
});
