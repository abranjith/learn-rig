import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DepthSwitcher,
  type DepthSwitcherOption,
  LessonStepper,
  type LessonStepperStage,
  NextTopicCard,
} from "../../src/index.ts";

afterEach(cleanup);

const STAGES: LessonStepperStage[] = [
  { id: "guess", label: "Quick guess", anchor: "lesson-guess" },
  { id: "learn", label: "Learn · 3 steps", anchor: "lesson-learn" },
  { id: "check", label: "Check yourself", anchor: "lesson-check" },
  { id: "next", label: "Next topic", anchor: "lesson-next" },
];

describe("LessonStepper", () => {
  it("renders an ordered list of stage links in a named navigation", () => {
    render(
      <LessonStepper label="Lesson progress" stages={STAGES} current="learn" done={["guess"]} />,
    );
    const nav = screen.getByRole("navigation", { name: "Lesson progress" });
    const list = within(nav).getByRole("list");
    expect(list.tagName).toBe("OL");
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#lesson-guess",
      "#lesson-learn",
      "#lesson-check",
      "#lesson-next",
    ]);
  });

  it("marks exactly one current stage and names done stages", () => {
    render(
      <LessonStepper
        label="Lesson progress"
        stages={STAGES}
        current="check"
        done={["guess", "learn"]}
      />,
    );
    const current = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "step");
    expect(current).toHaveLength(1);
    expect(current[0]?.textContent).toBe("Check yourself");
    expect(screen.getByRole("link", { name: "Quick guess, done" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Learn · 3 steps, done" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Next topic" }).dataset.state).toBe("upcoming");
  });

  it("never marks the current stage as done", () => {
    render(<LessonStepper label="Progress" stages={STAGES} current="guess" done={["guess"]} />);
    expect(screen.getByRole("link", { name: "Quick guess" }).dataset.state).toBe("current");
  });

  it("calls onSelect instead of following the anchor, and keeps anchors without it", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<LessonStepper label="Progress" stages={STAGES} current="guess" onSelect={onSelect} />);
    await user.click(screen.getByRole("link", { name: "Check yourself" }));
    expect(onSelect).toHaveBeenCalledWith("check");
    expect(window.location.hash).toBe("");
  });

  it("hides the connectors from assistive technology", () => {
    const { container } = render(
      <LessonStepper label="Progress" stages={STAGES} current="learn" />,
    );
    expect(container.querySelectorAll("li > span[aria-hidden='true']")).toHaveLength(3);
  });
});

const OPTIONS: DepthSwitcherOption[] = [
  { id: "L0", label: "Overview", written: true, current: true },
  { id: "L1", label: "Working knowledge", written: true, current: false },
  { id: "L2", label: "Expert", written: false, current: false },
];

describe("DepthSwitcher", () => {
  it("links written depths through renderLink and marks the current page", () => {
    const renderLink = vi.fn((option: DepthSwitcherOption, props) => (
      <a href={`/depth/${option.id}`} {...props} />
    ));
    render(
      <DepthSwitcher
        label="Depth"
        options={OPTIONS}
        renderLink={renderLink}
        unwrittenHint="Not written yet"
      />,
    );
    expect(renderLink.mock.calls.map(([option]) => option.id)).toEqual(["L0", "L1"]);
    const nav = screen.getByRole("navigation", { name: "Depth" });
    expect(within(nav).getByRole("link", { name: "Overview" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      within(nav).getByRole("link", { name: "Working knowledge" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("shows an unwritten depth as a disabled, focusable entry with its hint", () => {
    render(
      <DepthSwitcher
        label="Depth"
        options={OPTIONS}
        renderLink={(option, props) => <a href={`/${option.id}`} {...props} />}
        unwrittenHint="Not written yet"
      />,
    );
    const expert = screen.getByText("Expert");
    expect(expert.tagName).toBe("SPAN");
    expect(expert.dataset.state).toBe("unwritten");
    expect(expert.textContent).toBe("Expert. Not written yet");
    expect(expert.tabIndex).toBe(0);
    expect(screen.queryByRole("link", { name: /Expert/ })).toBeNull();
  });

  it("renders nothing for fewer than two depths", () => {
    const { container } = render(
      <DepthSwitcher
        label="Depth"
        options={OPTIONS.slice(0, 1)}
        renderLink={(option, props) => <a href={`/${option.id}`} {...props} />}
        unwrittenHint="Not written yet"
      />,
    );
    expect(container.innerHTML).toBe("");
  });
});

describe("NextTopicCard", () => {
  it("renders an anchor with the eyebrow and title", () => {
    render(<NextTopicCard eyebrow="Next topic" title="Breathing rhythm" href="/next" />);
    const link = screen.getByRole("link", { name: /Next topic.*Breathing rhythm/ });
    expect(link.getAttribute("href")).toBe("/next");
  });

  it("renders its content inside the child with asChild", () => {
    render(
      <NextTopicCard asChild eyebrow="Next topic" title="Present tense">
        <a href="/child" data-testid="child">
          Placeholder
        </a>
      </NextTopicCard>,
    );
    const link = screen.getByTestId("child");
    expect(link.getAttribute("href")).toBe("/child");
    expect(link.textContent).toContain("Next topic");
    expect(link.textContent).toContain("Present tense");
    expect(link.textContent).not.toContain("Placeholder");
    expect(link.dataset.pattern).toBe("next-topic-card");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
});
