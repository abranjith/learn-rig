import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Beat,
  type BeatMode,
  BeatStepper,
  type BeatStepperProps,
  FollowUpQuestion,
  type FollowUpQuestionProps,
  HunchPrompt,
} from "../../src/index.ts";

afterEach(cleanup);

describe("HunchPrompt", () => {
  it("reveals the answer next to the guess and reports the guess", async () => {
    const user = userEvent.setup();
    const onGuess = vi.fn();
    const onRevealedChange = vi.fn();
    render(
      <HunchPrompt
        prompt={<p>What happens next?</p>}
        reveal={<p>It falls.</p>}
        onGuess={onGuess}
        onRevealedChange={onRevealedChange}
      />,
    );
    expect(screen.queryByText("It falls.")).toBeNull();
    await user.type(screen.getByLabelText(/Just for you/), "It floats");
    await user.click(screen.getByRole("button", { name: "Show the answer" }));
    expect(onGuess).toHaveBeenCalledWith("It floats");
    expect(onRevealedChange).toHaveBeenCalledWith(true);
    expect(screen.getByText("It falls.")).toBeTruthy();
    expect(screen.getByText("It floats")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show the answer" })).toBeNull();
  });

  it("shows a dash when there was no guess, and never shows XP", async () => {
    const user = userEvent.setup();
    const onGuess = vi.fn();
    const { container } = render(<HunchPrompt prompt="Q?" reveal="A." onGuess={onGuess} />);
    await user.click(screen.getByRole("button", { name: "Show the answer" }));
    expect(onGuess).toHaveBeenCalledWith("");
    expect(screen.getByText("—")).toBeTruthy();
    expect(container.textContent).not.toMatch(/XP/);
  });

  it("can be controlled and relabeled", () => {
    render(
      <HunchPrompt
        prompt="Q?"
        reveal="Answer here"
        revealed
        labels={{ title: "Predict", whatHappens: "Result" }}
      />,
    );
    expect(screen.getByRole("region", { name: "Predict" })).toBeTruthy();
    expect(screen.getByText("Result")).toBeTruthy();
    expect(screen.getByText("Answer here")).toBeTruthy();
  });
});

const BEATS: Beat[] = [
  { id: "b1", content: <p>First beat</p>, actions: <span>[1]</span> },
  { id: "b2", content: <p>Second beat</p> },
  { id: "b3", content: <p>Third beat</p> },
];

function Stepper(props: Partial<BeatStepperProps>) {
  const [mode, setMode] = useState<BeatMode>("step");
  return (
    <BeatStepper
      beats={BEATS}
      mode={mode}
      onModeChange={setMode}
      onComplete={() => {}}
      {...props}
    />
  );
}

describe("BeatStepper", () => {
  it("steps forward and back, clamping at the start", async () => {
    const user = userEvent.setup();
    const onIndexChange = vi.fn();
    render(<Stepper onIndexChange={onIndexChange} />);
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    expect(screen.getByText("[1]")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Second beat")).toBeTruthy();
    expect(screen.queryByText("First beat")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("First beat")).toBeTruthy();
    expect(onIndexChange.mock.calls).toEqual([[1], [0]]);
  });

  it("moves focus to the new beat heading", async () => {
    const user = userEvent.setup();
    render(<Stepper />);
    expect(document.activeElement).toBe(document.body);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(document.activeElement?.textContent).toBe("Step 2 of 3");
  });

  it("supports the arrow keys and ignores them in text fields", async () => {
    const user = userEvent.setup();
    render(
      <BeatStepper
        beats={[{ id: "x", content: <input aria-label="note" /> }, ...BEATS]}
        mode="step"
        onModeChange={() => {}}
        onComplete={() => {}}
      />,
    );
    await user.click(screen.getByLabelText("note"));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    screen.getByRole("button", { name: "Next" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
  });

  it("calls onComplete once from the last beat", async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<Stepper defaultIndex={2} onComplete={onComplete} />);
    const finish = screen.getByRole("button", { name: "Continue to questions" });
    await user.click(finish);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
  });

  it("respects a controlled index and clamps an out-of-range one", () => {
    const { rerender } = render(<Stepper index={1} />);
    expect(screen.getByText("Second beat")).toBeTruthy();
    rerender(<Stepper index={9} />);
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
  });

  it("renders every beat in scroll mode and keeps the index when switching back", async () => {
    const user = userEvent.setup();
    render(<Stepper defaultIndex={1} />);
    expect(screen.getByRole("radio", { name: "Scroll" }).className).toContain(
      "data-[state=on]:bg-primary",
    );
    await user.click(screen.getByRole("radio", { name: "Scroll" }));
    for (const text of ["First beat", "Second beat", "Third beat"]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByRole("article", { name: "Step 2 of 3" })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Step" }));
    expect(screen.getByText("Second beat")).toBeTruthy();
    expect(screen.queryByText("First beat")).toBeNull();
  });

  it("hands off from scroll mode", async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(
      <BeatStepper beats={BEATS} mode="scroll" onModeChange={() => {}} onComplete={onComplete} />,
    );
    await user.click(screen.getByRole("button", { name: "Continue to questions" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("shows no mode toggle without onModeChange and numbers each card", () => {
    const { container } = render(<BeatStepper beats={BEATS} mode="scroll" />);
    expect(screen.queryByRole("group", { name: "Reading mode" })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    const cards = container.querySelectorAll("[data-beat]");
    expect([...cards].map((card) => card.className.includes("lr-reveal"))).toEqual([
      true,
      true,
      true,
    ]);
    expect([...cards].map((card) => card.querySelector("[aria-hidden]")?.textContent)).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(screen.getByText("[1]")).toBeTruthy();
  });

  it("has no finish button in scroll mode without onComplete", () => {
    render(<BeatStepper beats={BEATS} mode="scroll" />);
    expect(screen.queryByRole("button", { name: "Continue to questions" })).toBeNull();
  });

  it("finishes step mode without onComplete without throwing", async () => {
    const user = userEvent.setup();
    render(<BeatStepper beats={BEATS} mode="step" defaultIndex={2} />);
    await user.click(screen.getByRole("button", { name: "Continue to questions" }));
    expect(screen.getByText("Third beat")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("renders nothing for an empty beat list in step mode", () => {
    render(<BeatStepper beats={[]} mode="step" onModeChange={() => {}} onComplete={() => {}} />);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });
});

const OPTIONS = [
  { id: "a", content: "Alpha" },
  { id: "b", content: "Beta" },
  { id: "c", content: "Gamma" },
];

function question(props: Partial<FollowUpQuestionProps> = {}) {
  return (
    <FollowUpQuestion
      id="q1"
      prompt="Which one?"
      options={OPTIONS}
      multiple={false}
      status="unanswered"
      onSubmit={() => {}}
      {...props}
    />
  );
}

describe("FollowUpQuestion", () => {
  it("keeps Check answer outline until the learner works in the card", () => {
    render(question());
    const submit = screen.getByRole("button", { name: "Check answer" });
    expect(submit.className).toContain("border-border-strong");
    expect(submit.className).not.toMatch(/(^| )bg-primary( |$)/);
    expect(submit.className).toContain("group-focus-within/question:bg-primary");
    expect(submit.closest('[data-pattern="follow-up-question"]')?.className).toContain(
      "group/question",
    );
  });
  it("enables Submit only after a choice and submits it", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(question({ onSubmit }));
    const submit = screen.getByRole("button", { name: "Check answer" });
    expect(submit).toHaveProperty("disabled", true);
    await user.click(screen.getByLabelText("Beta"));
    expect(submit).toHaveProperty("disabled", false);
    await user.click(submit);
    expect(onSubmit).toHaveBeenCalledWith(["b"]);
  });

  it("submits several ids in option order in multiple mode", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(question({ multiple: true, onSubmit }));
    expect(
      screen.getAllByRole("checkbox").every((box) => box.closest("label[data-slot=choice-card]")),
    ).toBe(true);
    await user.click(screen.getByLabelText("Gamma"));
    await user.click(screen.getByLabelText("Alpha"));
    await user.click(screen.getByLabelText("Beta"));
    await user.click(screen.getByLabelText("Beta"));
    await user.click(screen.getByRole("button", { name: "Check answer" }));
    expect(onSubmit).toHaveBeenCalledWith(["a", "c"]);
  });

  it("shows a correct result in text, with XP and the explanation", () => {
    render(
      question({
        status: "correct",
        selected: ["b"],
        correctIds: ["b"],
        xpAwarded: 10,
        explanation: "Because.",
      }),
    );
    expect(screen.getByRole("status").textContent).toContain("Correct");
    expect(screen.getByText("+10 XP")).toBeTruthy();
    expect(screen.getByText("Because.")).toBeTruthy();
    expect(screen.getByText("Your answer, Correct answer")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check answer" })).toBeNull();
  });

  it("marks a wrong pick and the right answer separately", () => {
    const { container } = render(
      question({ status: "incorrect", selected: ["a"], correctIds: ["c"] }),
    );
    expect(screen.getByRole("status").textContent).toContain("Not quite");
    expect(container.querySelector('[data-option="a"]')?.textContent).toContain("Your answer");
    expect(container.querySelector('[data-option="a"]')?.className).toContain("border-danger");
    expect(container.querySelector('[data-option="c"]')?.textContent).toContain("Correct answer");
    expect(screen.queryByText(/XP/)).toBeNull();
  });

  it("says practice answers earn no XP", () => {
    render(question({ status: "correct", selected: ["b"], xpAwarded: 10, practice: true }));
    expect(screen.getByText("Practice: no XP")).toBeTruthy();
    expect(screen.queryByText("+10 XP")).toBeNull();
  });

  it("disables a flagged question and hides the explanation", () => {
    render(question({ status: "flagged", explanation: "Hidden" }));
    expect(screen.getByText(/Reported/)).toBeTruthy();
    expect(screen.queryByText("Hidden")).toBeNull();
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toHaveProperty("disabled", true);
    }
  });

  it("offers Report a problem only with a callback", async () => {
    const user = userEvent.setup();
    const onReportIssue = vi.fn();
    const { rerender } = render(question());
    expect(screen.queryByRole("button", { name: "Report a problem" })).toBeNull();
    rerender(question({ onReportIssue }));
    await user.click(screen.getByRole("button", { name: "Report a problem" }));
    expect(onReportIssue).toHaveBeenCalledTimes(1);
  });
});
