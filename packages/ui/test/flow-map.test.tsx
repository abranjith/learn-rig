import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { FlowMap } from "../src/index.ts";

afterEach(cleanup);
const activate = vi.fn();
function Example() {
  const [id, set] = useState("a");
  return (
    <FlowMap
      label="Map"
      panelId="panel"
      selectedId={id}
      onSelect={set}
      onActivate={activate}
      legend={{
        new: "New",
        read: "Read",
        next: "Next",
        hidden: "Hidden",
        challenge: "Challenge",
      }}
      pathFor={() => "M0 0"}
      lanes={["ab", "cd"].map((row) => ({
        id: row,
        title: row,
        progressText: "",
        tone: "mint",
        blocks: [...row].map((id) => ({
          id,
          title: id === "d" ? "Hidden topic" : id,
          state: id === "d" ? "hidden" : "new",
          stateLabel: "",
          accessibleName: `Topic ${id}`,
        })),
      }))}
      connectors={[
        { id: "x", from: "b", to: "d", kind: "prerequisite", done: false, visibility: "focus" },
      ]}
    />
  );
}
it("roves between rows and reveals only relevant connections", () => {
  const { container } = render(<Example />);
  const button = (id: string) => screen.getByRole("button", { name: `Topic ${id}` });
  const edge = () => container.querySelector("path[marker-end]");
  expect(container.querySelectorAll('button[tabindex="0"]')).toHaveLength(1);
  expect(container.querySelectorAll('section > svg[aria-hidden="true"]')).toHaveLength(3);
  expect(edge()).toBeNull();
  fireEvent.mouseEnter(button("d"));
  expect(edge()).toBeTruthy();
  fireEvent.mouseLeave(button("d"));
  expect(edge()).toBeNull();
  let current = "a";
  for (const [key, id] of [
    ["ArrowRight", "b"],
    ["ArrowRight", "c"],
    ["ArrowUp", "a"],
    ["ArrowDown", "c"],
    ["End", "d"],
    ["Home", "c"],
    ["ArrowLeft", "b"],
  ] as const) {
    fireEvent.keyDown(button(current), { key });
    current = id;
    expect(document.activeElement).toBe(button(id));
    expect(container.querySelector('[aria-current="true"]')).toBe(button(id));
  }
  expect(edge()).toBeTruthy();
  fireEvent.keyDown(button("b"), { key: "Enter" });
  expect(activate).toHaveBeenCalledWith("b", true);
  expect(screen.queryByText("d")).toBeNull();
});
