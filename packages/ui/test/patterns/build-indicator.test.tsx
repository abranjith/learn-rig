import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { BuildIndicator } from "../../src/index.ts";

afterEach(cleanup);

it.each(["running", "waiting", "paused", "several"] as const)(
  "has an icon, a short text and a whole name when %s",
  (state) => {
    render(<BuildIndicator state={state} text="Short" label="The whole message" href="#x" />);
    const link = screen.getByRole("link", { name: "The whole message" });
    expect(link.dataset.state).toBe(state);
    expect(link.querySelector("svg")).not.toBeNull();
    // The name says it all, so the text isn't read a second time.
    expect(screen.getByText("Short").getAttribute("aria-hidden")).toBe("true");
    expect(link.querySelector('[class*="animate-"]')).toBeNull();
  },
);

it.each([
  [0.25, "25 100"],
  [4, "100 100"],
  [Number.NaN, undefined],
  [0, undefined],
])("draws %s of the ring", (value, dash) => {
  const { container } = render(
    <BuildIndicator state="running" text="x" label="x" href="#x" value={value} />,
  );
  expect(container.querySelector("[stroke-dasharray]")?.getAttribute("stroke-dasharray")).toBe(
    dash,
  );
});

it("renders into a router link", () => {
  render(
    <BuildIndicator asChild state="paused" text="Paused" label="Course is paused" className="mine">
      <a href="/course" className="own">
        ignored
      </a>
    </BuildIndicator>,
  );
  const link = screen.getByRole("link", { name: "Course is paused" });
  expect(link.getAttribute("href")).toBe("/course");
  expect(link.classList.contains("own") && link.classList.contains("mine")).toBe(true);
  expect(link.textContent).toBe("Paused");
});
