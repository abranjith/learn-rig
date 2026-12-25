import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AppendixSection } from "../src/index.ts";

afterEach(cleanup);
it("toggles native grouped details", () => {
  const { container } = render(
    ["a", "b"].map((title) => (
      <AppendixSection
        key={title}
        icon="info"
        tone="neutral"
        title={title}
        name="group"
        hint="Hint"
      >
        Text
      </AppendixSection>
    )),
  );
  for (const summary of container.querySelectorAll("summary")) {
    fireEvent.click(summary);
    expect(summary.parentElement?.hasAttribute("open")).toBe(true);
    expect(container.querySelectorAll("details[open]")).toHaveLength(1);
  }
});

it("makes the content of a lazy section when it first opens, also from outside", () => {
  const section = (open: boolean) => (
    <AppendixSection icon="info" tone="neutral" title="Later" hint="Hint" lazy defaultOpen={open}>
      <p>Content</p>
    </AppendixSection>
  );
  const { container, rerender, queryByText } = render(section(false));
  expect(queryByText("Content")).toBeNull();
  rerender(section(true));
  expect(queryByText("Content")).not.toBeNull();
  fireEvent.click(container.querySelector("summary") as HTMLElement);
  expect(container.querySelector("details")?.open).toBe(false);
});
