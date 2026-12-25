import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  DEFAULT_STEP_LIST_LABELS,
  StepList,
  type StepListItem,
  type StepState,
} from "../../src/index.ts";

afterEach(cleanup);

const states = Object.keys(DEFAULT_STEP_LIST_LABELS) as StepState[];
const row = (text: string) => screen.getByText(text).closest("details");

it("lists the steps in order, each with its state in words", () => {
  render(
    <StepList steps={states.map((id) => ({ id, label: `Step ${id}`, state: id }))} label="S" />,
  );
  const items = within(screen.getByRole("list", { name: "S" })).getAllByRole("listitem");
  expect(items.map((item) => item.textContent)).toEqual(
    states.map((state) => `Step ${state} ${DEFAULT_STEP_LIST_LABELS[state]}`),
  );
  expect(items.filter((item) => item.getAttribute("aria-current") === "step")).toHaveLength(1);
  // Without a body a row is no control.
  expect(document.querySelector("summary")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

it("makes a body when its step first opens, and says when the learner opens it", async () => {
  const changed = vi.fn();
  render(
    <StepList
      label="S"
      labels={{ done: "Finished" }}
      onOpenChange={changed}
      steps={[{ id: "a", label: "First", state: "done", detail: "42s", body: <p>Inside</p> }]}
    />,
  );
  expect(screen.queryByText("Inside")).toBeNull();
  const summary = document.querySelector("summary") as HTMLElement;
  expect(summary.textContent).toBe("First Finished 42s");
  fireEvent.click(summary);
  expect(await screen.findByText("Inside")).toBeTruthy();
  expect(changed).toHaveBeenLastCalledWith("a", true);
  fireEvent.click(summary);
  expect(row("First")?.open).toBe(false);
  expect(changed).toHaveBeenLastCalledWith("a", false);
});

it("follows `open` until the learner takes over", () => {
  const steps = (first: boolean): StepListItem[] => [
    { id: "a", label: "First", state: "current", open: first, body: "One" },
    { id: "b", label: "Second", state: "waiting", open: !first, body: "Two" },
  ];
  const { rerender } = render(<StepList label="S" steps={steps(true)} />);
  expect([row("First")?.open, row("Second")?.open]).toEqual([true, false]);
  rerender(<StepList label="S" steps={steps(false)} />);
  expect([row("First")?.open, row("Second")?.open]).toEqual([false, true]);
  fireEvent.click(row("First")?.querySelector("summary") as HTMLElement);
  rerender(<StepList label="S" steps={steps(true)} />);
  rerender(<StepList label="S" steps={steps(false)} />);
  expect(row("First")?.open).toBe(true);
});

it("keeps an outer step open when a step inside it closes", () => {
  render(
    <StepList
      label="Outer"
      steps={[
        {
          id: "a",
          label: "Outside",
          state: "done",
          open: true,
          body: (
            <StepList
              label="Inner"
              steps={[{ id: "b", label: "Nested", state: "done", open: true, body: "Text" }]}
            />
          ),
        },
      ]}
    />,
  );
  fireEvent.click(row("Nested")?.querySelector("summary") as HTMLElement);
  expect(row("Nested")?.open).toBe(false);
  expect(row("Outside")?.open).toBe(true);
});
