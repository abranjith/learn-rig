import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { DEFAULT_STAGE_LIST_LABELS, StageList, type StageState } from "../../src/index.ts";

const states: StageState[] = ["done", "current", "waiting", "attention", "stopped"];
const stages = states.map((state) => ({ id: state, label: `Stage ${state}`, state }));

it("lists the stages in order, each with its state in words", () => {
  render(<StageList stages={stages} label="Research" />);
  const items = within(screen.getByRole("list", { name: "Research" })).getAllByRole("listitem");
  expect(items.map((item) => item.textContent)).toEqual(
    states.map((state) => `Stage ${state}${DEFAULT_STAGE_LIST_LABELS[state]}`),
  );
  expect(items.map((item) => item.getAttribute("aria-current"))).toEqual([
    null,
    "step",
    null,
    null,
    null,
  ]);
  expect(screen.queryByRole("status")).toBeNull();
});

it("uses own labels for some states and shows a detail", () => {
  const { container } = render(
    <StageList
      label="Research"
      labels={{ waiting: "Later" }}
      stages={[
        { id: "a", label: "First", state: "waiting" },
        { id: "b", label: "Second", state: "done", detail: <em>3 of 3 chapters</em> },
      ]}
    />,
  );
  const page = within(container);
  expect(page.getByText("Later")).toBeTruthy();
  expect(page.getByText("Done")).toBeTruthy();
  expect(page.getByText("3 of 3 chapters").tagName).toBe("EM");
});
